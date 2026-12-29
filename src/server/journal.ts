import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { isDay } from "../shared/daily.ts";
import { wordsIn, type DayOneJournals, type JournalInfo, type Sent } from "../shared/journal.ts";
import type { Proof } from "../shared/proof.ts";
import type { Daily } from "./daily.ts";
import { DayOne, DayOneError } from "./dayone.ts";
import { Proofreader, ProofError } from "./proofread.ts";
import { replaceFile } from "./replace-file.ts";
import type { ConfigStore } from "./store.ts";

// What was written on the daily page: kept in journal.json beside
// dashboard.yaml as it is typed, handed to Day One when it is saved, and
// dropped only once Day One no longer lists it as waiting to be sent. Until
// then that file may be the only copy, so one that will not parse is never
// written over.

const page = z.object({
  day: z.string().refine(isDay),
  // The entry's id in Day One, chosen here, so saving twice makes one entry.
  id: z.string(),
  began: z.string(),
  text: z.string(),
  response: z.boolean().default(false),
  words: z.number(),
  state: z.enum(["draft", "waiting", "there", "refused"]),
  // What Day One calls it while it waits to be sent.
  outbox: z.string().nullable(),
  problem: z.string().nullable(),
});
const saved = z.object({ pages: z.array(page) });
type Page = z.infer<typeof page>;

const MIN = 60_000;
// How long to wait before each new try, the last one from then on.
const TRIES_MS = [MIN, 5 * MIN, 15 * MIN, 30 * MIN];
// Days a page already in Day One is remembered, for the word count.
const REMEMBERED = 3;

export type Outcome = { ok: true } | { ok: false; error: string };

type Options = {
  // Whether the config is your own. Nothing is written beside the example.
  own?: boolean;
  dayone?: DayOne;
  proofreader?: Proofreader;
  now?: () => number;
};

export class Journal {
  #store: ConfigStore;
  #daily: Daily;
  #own: boolean;
  #dayone: DayOne;
  #proofreader: Proofreader;
  #now: () => number;
  #pages: Page[] = [];
  #loaded: Promise<void> | null = null;
  // Writes run one after another, each with everything known by then.
  #writes: Promise<void> = Promise.resolve();
  #sending: Promise<void> | null = null;
  // Something was saved while a sync was already under way.
  #more = false;
  #tries = 0;
  #timer: NodeJS.Timeout | null = null;

  constructor(store: ConfigStore, daily: Daily, { own = true, dayone = new DayOne(), proofreader = new Proofreader(), now = Date.now }: Options = {}) {
    this.#store = store;
    this.#daily = daily;
    this.#own = own;
    this.#dayone = dayone;
    this.#proofreader = proofreader;
    this.#now = now;
  }

  // Picks up whatever was still waiting when Marquee last stopped.
  async start(): Promise<void> {
    await this.#load();
    if (this.#waiting().length > 0) void this.#send();
  }

  close(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
  }

  // Done once nothing is being sent.
  async idle(): Promise<void> {
    while (this.#sending) await this.#sending;
  }

  async info(day: string): Promise<JournalInfo> {
    await this.#load();
    const last = this.#pages.filter((each) => each.day === day && each.state !== "draft").at(-1);
    return {
      day,
      text: this.#draft(day)?.text ?? "",
      response: this.#draft(day)?.response ?? false,
      sent: last ? { state: this.#stateOf(last), words: last.words, problem: last.problem } : null,
      left: this.#pages.filter((each) => each.day < day && each.state === "draft").map(({ day, words }) => ({ day, words })),
    };
  }

  // The words so far. Clearing them all forgets the page.
  async keep(day: string, text: string, response = false): Promise<Outcome> {
    return this.#guard(async () => {
      this.#keep(day, text, response);
      await this.#write();
    });
  }

  // Corrects a day's page before it is saved, and says what changed so the
  // screen can show it. Never a reason not to save: whatever goes wrong here
  // leaves the words as they were typed.
  async proof(day: string): Promise<Proof> {
    const { proofread, proofread_prompt: prompt } = this.#store.config?.daily ?? {};
    const asTyped = (problem: string | null = null): Proof => ({ text: this.#draft(day)?.text ?? "", changes: [], problem });
    if (!this.#own || !proofread) return asTyped();
    try {
      await this.#load();
      const typed = this.#draft(day)?.text;
      if (!typed) return asTyped();
      const { text, changes } = await this.#proofreader.read(typed, prompt);
      const draft = this.#draft(day);
      // Another window typed on, or saved it, while Claude was reading.
      if (draft?.text !== typed || changes.length === 0) return asTyped();
      this.#keep(day, text, draft.response);
      await this.#write();
      return { text, changes, problem: null };
    } catch (error) {
      return asTyped(error instanceof ProofError ? error.message : wordsOf(error));
    }
  }

  // Why pages cannot be corrected on this PC, for Settings.
  async proofProblem(): Promise<string | null> {
    return this.#proofreader.problem();
  }

  // Hands a day's page to Day One. It is safe on this PC when this answers;
  // sending it on takes a while and may have to wait for the network.
  async save(day: string): Promise<Outcome> {
    return this.#guard(async () => {
      const draft = this.#draft(day);
      if (!draft) throw new DayOneError("There is nothing to save yet");
      const { journal: wanted, tag, heading } = this.#store.config?.daily ?? {};
      if (!wanted) throw new DayOneError("Choose a Day One journal in Settings first");
      const journal = await this.#dayone.journal(wanted);
      const { text, response } = draft;
      // The words matter most: a book that has gone since leaves them to be
      // saved without it.
      const passage = heading || response ? (await this.#daily.info(day)).passage : null;
      const outbox = await this.#dayone.write({
        id: draft.id,
        journal: journal.id,
        at: draft.began,
        zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        text,
        ...(passage?.title ? { title: passage.title } : {}),
        ...(passage && response ? { passage } : {}),
        ...(tag ? { tag } : {}),
      });
      // Another window typed on while Day One took the page. What it has is
      // what was sent, and the rest stays here as a page of its own.
      if (draft.text !== text) this.#pages.push({ ...draft, id: newId(), began: new Date(this.#now()).toISOString() });
      Object.assign(draft, { text, words: wordsIn(text), response, state: "waiting", outbox, problem: null });
      await this.#write();
      this.#tries = 0;
      void this.#send();
    });
  }

  // Another go at a page Day One turned down.
  async retry(day: string): Promise<Outcome> {
    return this.#guard(async () => {
      const refused = this.#pages.filter((each) => each.day === day && each.state === "refused");
      for (const each of refused) {
        if (each.outbox) await this.#dayone.retry(each.outbox);
        Object.assign(each, { state: "waiting", problem: null });
      }
      await this.#write();
      this.#tries = 0;
      if (this.#waiting().length > 0) void this.#send();
    });
  }

  async journals(): Promise<DayOneJournals> {
    try {
      return { journals: await this.#dayone.journals(), problem: null };
    } catch (error) {
      return { journals: [], problem: `${wordsOf(error)}.` };
    }
  }

  #draft(day: string): Page | undefined {
    return this.#pages.find((each) => each.day === day && each.state === "draft");
  }

  #waiting(): Page[] {
    return this.#pages.filter((each) => each.state === "waiting");
  }

  #stateOf(each: Page): Sent["state"] {
    if (each.state === "waiting") return this.#sending ? "sending" : "waiting";
    return each.state === "refused" ? "refused" : "there";
  }

  #keep(day: string, text: string, response: boolean): void {
    const draft = this.#draft(day);
    if (text.trim() === "") {
      this.#pages = this.#pages.filter((each) => each !== draft);
      return;
    }
    const words = wordsIn(text);
    if (draft) Object.assign(draft, { text, words, response });
    else this.#pages.push({ day, id: newId(), began: new Date(this.#now()).toISOString(), text, response, words, state: "draft", outbox: null, problem: null });
  }

  // One sync at a time, for everything waiting. What is still queued after it
  // is tried again later.
  #send(): Promise<void> {
    if (this.#sending) {
      this.#more = true;
      return this.#sending;
    }
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    this.#sending = this.#sync().finally(() => {
      this.#sending = null;
      if (this.#waiting().length === 0) {
        this.#tries = 0;
        this.#more = false;
        return;
      }
      if (this.#more) {
        this.#more = false;
        void this.#send();
        return;
      }
      this.#timer = setTimeout(() => void this.#send(), TRIES_MS[Math.min(this.#tries++, TRIES_MS.length - 1)]);
      this.#timer.unref();
    });
    return this.#sending;
  }

  async #sync(): Promise<void> {
    try {
      const sending = this.#waiting();
      await this.#dayone.sync().catch((error: unknown) => console.warn(`journal: ${wordsOf(error)}`));
      const queued = new Map((await this.#dayone.queued()).map((item) => [item.id, item]));
      for (const each of sending) {
        const item = queued.get(each.outbox ?? "");
        // Gone from the queue: Day One has it, and so the words can go.
        if (!item) Object.assign(each, { state: "there", text: "", outbox: null });
        else if (item.status === "failed") Object.assign(each, { state: "refused", problem: item.problem?.slice(0, 200) ?? null });
      }
      await this.#write();
    } catch (error) {
      console.warn(`journal: ${wordsOf(error)}`);
    }
  }

  async #guard(action: () => Promise<void>): Promise<Outcome> {
    if (!this.#own) return { ok: false, error: "Marquee is showing the example dashboard. Copy config.example to config first" };
    try {
      await this.#load();
      await action();
      return { ok: true };
    } catch (error) {
      return { ok: false, error: wordsOf(error) };
    }
  }

  get #file(): string {
    return join(this.#store.dir, "journal.json");
  }

  #load(): Promise<void> {
    this.#loaded ??= this.#read().catch((error: unknown) => {
      // Asked again next time, once someone has seen to the file.
      this.#loaded = null;
      throw error;
    });
    return this.#loaded;
  }

  async #read(): Promise<void> {
    if (!this.#own) return;
    let text: string;
    try {
      text = await readFile(this.#file, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw new DayOneError("journal.json cannot be read");
    }
    try {
      this.#pages = saved.parse(JSON.parse(text)).pages;
    } catch {
      throw new DayOneError("journal.json is damaged. Mend it or move it away");
    }
  }

  #write(): Promise<void> {
    const since = new Date(this.#now() - REMEMBERED * 24 * 60 * MIN).toISOString();
    this.#pages = this.#pages.filter((each) => each.state !== "there" || each.began > since);
    this.#writes = this.#writes
      .catch(() => undefined)
      .then(() => replaceFile(this.#file, `${JSON.stringify({ pages: this.#pages }, null, 1)}\n`))
      .catch(() => {
        throw new DayOneError("Marquee could not save journal.json");
      });
    return this.#writes;
  }
}

const newId = () => randomBytes(16).toString("hex").toUpperCase();
const wordsOf = (error: unknown) => (error instanceof DayOneError ? error.message : "Something went wrong with the journal");
