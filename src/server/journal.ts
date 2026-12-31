import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { isDay, type Passage } from "../shared/daily.ts";
import { wordsIn, type DayOneJournals, type JournalInfo, type Sent } from "../shared/journal.ts";
import type { Proof } from "../shared/proof.ts";
import type { Daily } from "./daily.ts";
import { DayOne, DayOneError, tagOf } from "./dayone.ts";
import { Proofreader, ProofError } from "./proofread.ts";
import { replaceFile } from "./replace-file.ts";
import type { ConfigStore } from "./store.ts";

// What was written on the daily page: kept in journal.json beside
// dashboard.yaml as it is typed, handed to Day One a while after it is saved,
// and dropped only once Day One no longer lists it as waiting to be sent.
// Until then that file may be the only copy, so one that will not parse is
// never written over.
//
// The while is for someone who saved too soon. An entry goes to Day One once
// and is never edited there, so a page can be opened again only before it goes.
// One that Claude could not check waits longer, since signing in again or a
// usage limit takes more than a moment. It still goes by itself in the end.

const page = z.object({
  day: z.string().refine(isDay),
  // The entry's id in Day One, chosen here, so saving twice makes one entry.
  id: z.string(),
  began: z.string(),
  text: z.string(),
  response: z.boolean().default(false),
  words: z.number(),
  state: z.enum(["draft", "held", "waiting", "there", "refused"]),
  // When a held page goes to Day One.
  until: z.string().nullable().default(null),
  // What Day One calls it while it waits to be sent.
  outbox: z.string().nullable(),
  problem: z.string().nullable(),
  // Why Claude could not check it, when it was asked to.
  unread: z.string().nullable().default(null),
});
const saved = z.object({ pages: z.array(page) });
type Page = z.infer<typeof page>;

const MIN = 60_000;
// How long a saved page can be opened again.
const HOLD_MS = 30_000;
const UNREAD_HOLD_MS = 60 * MIN;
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
  hold?: number;
  unreadHold?: number;
  // Called once Day One's copy on this PC may hold a new entry.
  sent?: () => void;
};

export class Journal {
  #store: ConfigStore;
  #daily: Daily;
  #own: boolean;
  #dayone: DayOne;
  #proofreader: Proofreader;
  #now: () => number;
  #hold: number;
  #unreadHold: number;
  #sent: () => void;
  #pages: Page[] = [];
  #loaded: Promise<void> | null = null;
  // Writes run one after another, each with everything known by then.
  #writes: Promise<void> = Promise.resolve();
  #sending: Promise<void> | null = null;
  // Something was saved while a sync was already under way.
  #more = false;
  #tries = 0;
  #timer: NodeJS.Timeout | null = null;

  constructor(store: ConfigStore, daily: Daily, { own = true, dayone = new DayOne(), proofreader = new Proofreader(), now = Date.now, hold = HOLD_MS, unreadHold = UNREAD_HOLD_MS, sent = () => undefined }: Options = {}) {
    this.#store = store;
    this.#daily = daily;
    this.#own = own;
    this.#dayone = dayone;
    this.#proofreader = proofreader;
    this.#now = now;
    this.#hold = hold;
    this.#unreadHold = unreadHold;
    this.#sent = sent;
  }

  // Picks up whatever was still waiting when Marquee last stopped.
  async start(): Promise<void> {
    await this.#load();
    if (this.#unsent().length > 0) void this.#send();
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
      sent: last ? { state: this.#stateOf(last), words: last.words, problem: last.problem, unread: last.unread } : null,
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
  // leaves the words as they were typed. The day's passage is no part of it:
  // an entry that answers one has it added in #hand, straight from the book.
  async proof(day: string): Promise<Proof> {
    const { proofread, proofread_prompt: prompt } = this.#store.config?.daily ?? {};
    const asTyped = (problem: string | null = null): Proof => ({ text: this.#draft(day)?.text ?? "", changes: [], problem });
    if (!this.#own || !proofread) return asTyped();
    // The save that follows writes it down.
    const note = (unread: string | null) => {
      const draft = this.#draft(day);
      if (draft) draft.unread = unread;
    };
    try {
      await this.#load();
      const typed = this.#draft(day)?.text;
      if (!typed) return asTyped();
      note(null);
      const { passage } = await this.#daily.info(day);
      const { text, changes } = await this.#proofreader.read(typed, prompt, passage ? printed(passage) : "");
      const draft = this.#draft(day);
      // Another window typed on, or saved it, while Claude was reading.
      if (draft?.text !== typed || changes.length === 0) return asTyped();
      this.#keep(day, text, draft.response);
      await this.#write();
      return { text, changes, problem: null };
    } catch (error) {
      const problem = error instanceof ProofError ? error.message : wordsOf(error);
      note(problem);
      return asTyped(problem);
    }
  }

  // Why pages cannot be corrected on this PC, for Settings.
  async proofProblem(): Promise<string | null> {
    return this.#proofreader.problem();
  }

  // Opens a terminal on this PC that signs Claude Code in.
  async signIn(): Promise<Outcome> {
    try {
      await this.#proofreader.signIn();
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof ProofError ? error.message : "The terminal did not open. Run claude auth login in one" };
    }
  }

  // Finishes a day's page. It is safe on this PC when this answers. It goes to
  // Day One once nobody can open it again, and may have to wait for the network.
  async save(day: string): Promise<Outcome> {
    return this.#guard(async () => {
      const draft = this.#draft(day);
      if (!draft) throw new DayOneError("There is nothing to save yet");
      // Asked now, while there is someone here to put it right.
      await this.#journal();
      Object.assign(draft, { state: "held", until: new Date(this.#now() + (draft.unread ? this.#unreadHold : this.#hold)).toISOString(), problem: null });
      await this.#write();
      this.#tries = 0;
      void this.#send();
    });
  }

  // Makes the page saved last a draft again, for someone who was not done.
  async reopen(day: string): Promise<Outcome> {
    return this.#guard(async () => {
      if (this.#draft(day)) throw new DayOneError("Another page is already begun");
      const last = this.#pages.filter((each) => each.day === day && this.#open(each)).at(-1);
      if (!last) throw new DayOneError("That page is already on its way to Day One");
      Object.assign(last, { state: "draft", until: null, unread: null });
      await this.#write();
    });
  }

  // Ends the wait of a page Claude could not check, for someone who would
  // rather have it in Day One as typed.
  async send(day: string): Promise<Outcome> {
    return this.#guard(async () => {
      const now = new Date(this.#now()).toISOString();
      for (const each of this.#pages) if (each.day === day && each.unread && this.#open(each)) each.until = now;
      await this.#write();
      this.#tries = 0;
      if (this.#unsent().length > 0) void this.#send();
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
      if (this.#unsent().length > 0) void this.#send();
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

  // Whether a saved page can still be opened again.
  #open(each: Page): boolean {
    return each.state === "held" && Date.parse(each.until ?? "") > this.#now();
  }

  // Every saved page Day One does not have yet, and those that may go now.
  #unsent(): Page[] {
    return this.#pages.filter((each) => each.state === "held" || each.state === "waiting");
  }

  #due(): Page[] {
    return this.#unsent().filter((each) => !this.#open(each));
  }

  #stateOf(each: Page): Sent["state"] {
    if (this.#open(each)) return "held";
    if (each.state === "held" || each.state === "waiting") return this.#sending ? "sending" : "waiting";
    return each.state === "refused" ? "refused" : "there";
  }

  async #journal(): Promise<string> {
    const wanted = this.#store.config?.daily?.journal;
    if (!wanted) throw new DayOneError("Choose a Day One journal in Settings first");
    return (await this.#dayone.journal(wanted)).id;
  }

  #keep(day: string, text: string, response: boolean): void {
    const draft = this.#draft(day);
    if (text.trim() === "") {
      this.#pages = this.#pages.filter((each) => each !== draft);
      return;
    }
    const words = wordsIn(text);
    if (draft) Object.assign(draft, { text, words, response });
    else this.#pages.push({ day, id: newId(), began: new Date(this.#now()).toISOString(), text, response, words, state: "draft", until: null, outbox: null, problem: null, unread: null });
  }

  // One sync at a time, for everything that may go. What is still queued after
  // it is tried again later, and held pages have their turn when it comes.
  #send(): Promise<void> {
    if (this.#sending) {
      this.#more = true;
      return this.#sending;
    }
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    this.#sending = this.#sync().finally(() => {
      this.#sending = null;
      if (this.#more && this.#due().length > 0) {
        this.#more = false;
        void this.#send();
        return;
      }
      this.#more = false;
      // A held page not tried yet goes when its time comes, even if that came
      // since the sync looked. Whatever was tried and is still here waits longer.
      const untried = (each: Page) => each.state === "held" && each.problem === null;
      const unsent = this.#unsent();
      const waits = unsent.filter(untried).map((each) => Math.max(0, Date.parse(each.until ?? "") - this.#now() || 0));
      if (!unsent.every(untried)) waits.push(TRIES_MS[Math.min(this.#tries++, TRIES_MS.length - 1)]!);
      else this.#tries = 0;
      if (waits.length === 0) return;
      this.#timer = setTimeout(() => void this.#send(), Math.min(...waits));
      this.#timer.unref();
    });
    return this.#sending;
  }

  async #sync(): Promise<void> {
    try {
      const due = this.#due();
      if (due.length === 0) return;
      for (const each of due) if (each.state === "held") await this.#hand(each);
      const sending = due.filter((each) => each.state === "waiting");
      if (sending.length === 0) return;
      await this.#dayone.sync().catch((error: unknown) => console.warn(`journal: ${wordsOf(error)}`));
      this.#sent();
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

  // Gives a page to Day One's tool. One it cannot take stays here, with the
  // reason, and is tried again.
  async #hand(each: Page): Promise<void> {
    try {
      const { tag, heading } = this.#store.config?.daily ?? {};
      const journal = await this.#journal();
      const { id, day, began, text, response } = each;
      // The words matter most: a book that has gone since leaves them to be
      // saved without it.
      const { passage, book } = heading || response ? await this.#daily.info(day) : { passage: null, book: null };
      // An answer to the passage is tagged with its book, to be found by.
      const tags = [tag, passage && response && book ? tagOf(book.title) : null].filter((each) => each != null);
      const outbox = await this.#dayone.write({
        id,
        journal,
        at: began,
        zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        text,
        ...(passage?.title ? { title: passage.title } : {}),
        ...(passage && response ? { passage, ...(book ? { origin: { title: book.title, author: book.author, day } } : {}) } : {}),
        tags: tags.filter((each, i) => tags.findIndex((other) => other.toLowerCase() === each.toLowerCase()) === i),
      });
      Object.assign(each, { state: "waiting", until: null, outbox, problem: null });
    } catch (error) {
      each.problem = wordsOf(error);
    }
    await this.#write();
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

const printed = ({ title, epigraph, source, body }: Passage) => [title, ...[...epigraph, source, ...body.map(({ runs }) => runs)].map((runs) => runs.map(({ text }) => text).join(""))].join("\n");
const newId = () => randomBytes(16).toString("hex").toUpperCase();
const wordsOf = (error: unknown) => (error instanceof DayOneError ? error.message : "Something went wrong with the journal");
