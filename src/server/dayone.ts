import { existsSync } from "node:fs";
import { posix, win32 } from "node:path";
import { z } from "zod";
import { dateOf, type Passage, type Run as Words } from "../shared/daily.ts";
import type { DayOneJournal, EntryBlock, EntryMedia } from "../shared/journal.ts";
import { blocksOf, wordsWritten } from "./entry-text.ts";
import { launch, passEnv, type Ran } from "./program.ts";

// Day One's own command line tool, @dayone/cli, which holds the sign-in and
// the encryption key, so Marquee never sees either. It saves an entry on this
// machine at once and sends it on the next `dayone sync`.

// An error in words for the wall. `quoted` when some of them are the tool's
// own, which may only go to someone who may read the journal.
export class DayOneError extends Error {
  readonly quoted: boolean;

  constructor(message: string, quoted = false) {
    super(message);
    this.quoted = quoted;
  }
}

const MISSING = "Day One’s command line tool is not on this PC. Install it with npm install -g @dayone/cli";
const SIGNED_OUT = "Day One is signed out on this PC. Run dayone setup in a terminal";
const EMPTY = "Day One has no journals on this PC yet. Run dayone sync in a terminal";

const SAID = "Day One said: ";

const QUICK_MS = 20_000;
// The first sync brings down every journal, which can take a while.
const SYNC_MS = 10 * 60_000;
// Entries to a page of a journal's list.
const PAGE = 500;

export type Run = (args: string[], options?: { input?: string; timeout?: number }) => Promise<string>;

// The book a quoted passage is from, and the day it stands under there.
export type Origin = { title: string; author: string | null; day: string };
// `title` heads the entry and `passage` is quoted under the words.
export type Entry = { id: string; journal: string; at: string; zone: string; text: string; tags?: string[]; title?: string; passage?: Passage; origin?: Origin };
export type Queued = { id: string; status: string; problem: string | null };

// A journal as chosen in Day One: `concealed` ones show nothing of themselves,
// and the others may stay out of the streak or of On This Day.
export type Shelf = DayOneJournal & { concealed: boolean; streaks: boolean; memories: boolean };
// An entry without its words: how many it has, and when it was written.
export type Listed = { id: string; at: number; zone: string | null; allDay: boolean; words: number };
export type Full = Listed & { tags: string[]; blocks: EntryBlock[]; media: EntryMedia };

const on = z.unknown().optional().transform((value) => value === true || value === 1);
const journals = z.object({ items: z.array(z.looseObject({ id: z.string(), name: z.string().nullish(), conceal: on, hide_streaks: on, hide_on_this_day: on })) });
// Entries go back years and through every version of the apps, so one that
// lacks something is read for the rest.
const when = z.unknown().optional().transform((value) => {
  const ms = typeof value === "number" ? value : typeof value === "string" ? (/^-?\d+(\.\d+)?$/.test(value) ? Number(value) : Date.parse(value)) : NaN;
  return Number.isFinite(ms) ? ms : null;
});
const content = z.looseObject({ date: when, timeZone: z.string().nullish().catch(null), isAllDay: on, body: z.unknown().optional(), richTextJSON: z.unknown().optional() });
const listed = z.object({ items: z.array(content.extend({ id: z.string() })), next_cursor: z.string().nullish(), has_more: z.boolean().nullish() });
const full = z.object({ entry: content.extend({ tags: z.array(z.string()).nullish().catch(null), moments: z.array(z.looseObject({ type: z.string().nullish() })).nullish().catch(null) }) });
const written = z.object({ outbox_id: z.string() });
const outbox = z.object({ items: z.array(z.looseObject({ id: z.string(), status: z.string(), last_error: z.string().nullish() })) });

export class DayOne {
  #run: Run;
  #syncs: Promise<void> = Promise.resolve();

  constructor(run: Run = runner(process.env)) {
    this.#run = run;
  }

  async journals(): Promise<DayOneJournal[]> {
    return (await this.shelves()).map(({ id, name }) => ({ id, name }));
  }

  async shelves(): Promise<Shelf[]> {
    const { items } = read(journals, await this.#run(["list", "journals"]));
    const named = items.flatMap(({ id, name, conceal, hide_streaks, hide_on_this_day }) => (name?.trim() ? [{ id, name: name.trim(), concealed: conceal, streaks: !hide_streaks, memories: !hide_on_this_day }] : []));
    if (named.length === 0) throw new DayOneError(EMPTY);
    return named;
  }

  // The journal the config names, by its id or its name.
  async journal(wanted: string): Promise<DayOneJournal> {
    return named(await this.journals(), wanted);
  }

  // Every entry of a journal, from the copy on this PC. The words are counted
  // and let go page by page, so no list of them is ever held.
  async entries(journal: string): Promise<Listed[]> {
    const all: Listed[] = [];
    let cursor: string | null = null;
    for (;;) {
      const args = ["list", "entries", "--journal-id", journal, "--sort", "desc", "--sort-method", "entryDate", "--limit", String(PAGE), "--fields", "id,date,timeZone,isAllDay,body,richTextJSON"];
      if (cursor) args.push("--cursor", cursor);
      const { items, next_cursor, has_more } = read(listed, await this.#run(args));
      for (const { id, ...item } of items) if (item.date !== null) all.push({ id, at: item.date, zone: item.timeZone ?? null, allDay: item.isAllDay, words: wordsWritten(blocksOf(item)) });
      if (!has_more || !next_cursor || next_cursor === cursor) return all;
      cursor = next_cursor;
    }
  }

  // One entry whole, from the copy on this PC.
  async entry(id: string): Promise<Full> {
    const { entry } = read(full, await this.#run(["entry", "read", "--entry-id", id]));
    const blocks = blocksOf(entry);
    const media: EntryMedia = { photos: 0, videos: 0, audio: 0, files: 0 };
    for (const { type } of entry.moments ?? []) media[/photo|image/i.test(type ?? "") ? "photos" : /video/i.test(type ?? "") ? "videos" : /audio/i.test(type ?? "") ? "audio" : "files"]++;
    return { id, at: entry.date ?? 0, zone: entry.timeZone ?? null, allDay: entry.isAllDay, words: wordsWritten(blocks), tags: entry.tags ?? [], blocks, media };
  }

  // Saves an entry on this machine and queues it. The words go in through
  // stdin, since every program can read another's arguments. Saving the same
  // id again before it is sent replaces it, so a retry never makes two.
  async write(entry: Entry): Promise<string> {
    const args = ["entry", "write", "--journal-id", entry.journal, "--entry-id", entry.id, "--date", entry.at, "--time-zone", entry.zone, "--body-stdin"];
    for (const tag of entry.tags ?? []) args.push(`--tag=${tag}`);
    return read(written, await this.#run(args, { input: bodyOf(entry) })).outbox_id;
  }

  // What is still waiting to be sent, or was turned down.
  async queued(): Promise<Queued[]> {
    const { items } = read(outbox, await this.#run(["outbox", "list"]));
    return items.map(({ id, status, last_error }) => ({ id, status, problem: last_error ?? null }));
  }

  // A sync can say it went well with no network at all, so its answer is
  // left alone: only `queued` tells what was sent. One at a time: a page just
  // written needs a sync that starts after it, so each has its own turn.
  sync(): Promise<void> {
    const mine = this.#syncs.then(async () => void (await this.#run(["sync"], { timeout: SYNC_MS })));
    this.#syncs = mine.catch(() => undefined);
    return mine;
  }

  async retry(id: string): Promise<void> {
    await this.#run(["outbox", "retry", "--id", id]);
  }
}

// By its id or its name.
export function named<J extends DayOneJournal>(all: readonly J[], wanted: string): J {
  const found = all.find(({ id }) => id === wanted) ?? all.find(({ name }) => name.toLowerCase() === wanted.trim().toLowerCase());
  if (!found) throw new DayOneError(`Day One has no journal called ${wanted}`);
  return found;
}

function bodyOf({ title, text, passage, origin }: Entry): string {
  return [title && `# ${plain(title.replace(/\s+/g, " ").trim())}`, markdownOf(text), passage && quoteOf(passage, origin)].filter(Boolean).join("\n\n");
}

// The passage as one block quote, in the order the daily page shows it, under
// its title and the book it is from. Those stand inside the quote so that they
// never count as words someone wrote.
export function quoteOf({ title, epigraph, source, body }: Passage, origin?: Origin): string {
  const blocks = [...epigraph.map((runs) => ({ kind: "text", runs })), { kind: "text", runs: source }, ...body];
  const named = title.replace(/\s+/g, " ").trim();
  const head = [named && `**${plain(named)}**`, origin && fromOf(origin)].filter(Boolean).join("  \n> ");
  let quote = head && `> ${head}`;
  let before = head && "text";
  for (const { kind, runs } of blocks) {
    const words = runsOf(runs);
    if (!words) continue;
    // Day One's tool drops an empty line inside a quote, and the paragraphs
    // would run together. A line that holds a space of its own stays.
    if (before) quote += before === "item" && kind === "item" ? "\n" : "\n>\n> &nbsp;\n>\n";
    quote += `> ${kind === "item" ? "- " : ""}${words}`;
    before = kind;
  }
  return quote;
}

// "From The Daily Stoic by Ryan Holiday, July 4".
function fromOf({ title, author, day }: Origin): string {
  const date = dateOf(day).toLocaleDateString("en", { month: "long", day: "numeric" });
  return `From *${plain(title)}*${author ? ` by ${plain(author)}` : ""}, ${date}`;
}

// A tag for answers to a book's passages, from its name: "The Daily Dad: 366
// Meditations" gives dailydad.
export function tagOf(title: string): string | null {
  const words = title.toLowerCase().split(/[:(]/)[0]!.replace(/['’]/g, "").match(/[\p{L}\p{N}]+/gu) ?? [];
  return (words.length > 1 && /^(the|an?)$/.test(words[0]!) ? words.slice(1) : words).join("") || null;
}

function runsOf(runs: readonly Words[]): string {
  const words = runs
    .map(({ text, italic }) => {
      // Stars only work right against the words, so the spaces go outside.
      const [, lead = "", inside = "", trail = ""] = /^(\s*)(.*?)(\s*)$/s.exec(text)!;
      return italic && inside ? `${lead}*${plain(inside)}*${trail}` : lead + plain(inside) + trail;
    })
    .join("")
    .replace(/[^\S\n]+/g, " ")
    .trim()
    .replace(/ ?\n\s*/g, "  \n> ");
  // A paragraph that opens like a list is still a paragraph.
  return words.replace(/^([-+])(?= )/, "\\$1").replace(/^(\d+)([.)])(?= )/, "$1\\$2");
}

// Printed words, with nothing in them left to mean Markdown.
const plain = (text: string) => text.replace(/[\\`*_[\]<>#~=|&!]/g, "\\$&");

// The CLI reads Markdown, where one line break is only a space and four
// spaces make code. Someone typing a journal means neither.
export function markdownOf(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .trim()
    .replace(/^(?:\t| {4,})\s*(?=\S)/gm, "")
    .replace(/[ \t]*\n(?=[^\n])/g, (_end, at: number, all: string) => (at === 0 || all[at - 1] === "\n" ? "\n" : "  \n"));
}

function read<T>(shape: z.ZodType<T>, text: string): T {
  try {
    return shape.parse(JSON.parse(text));
  } catch {
    throw new DayOneError("Day One’s command line tool gave an answer Marquee does not know. Try npm install -g @dayone/cli@latest");
  }
}

// Where the program is: MARQUEE_DAYONE, or on the PATH. npm puts a script
// there on Windows, which cannot run without a shell, so the real program is
// looked up in the package behind it. npm's folder is tried even when the
// PATH lacks it, as it does for an app that started before the install.
export function findDayOne(env: NodeJS.ProcessEnv, platform: string = process.platform, exists: (path: string) => boolean = existsSync): string | null {
  if (env.MARQUEE_DAYONE) return env.MARQUEE_DAYONE;
  const windows = platform === "win32";
  const { join, delimiter } = windows ? win32 : posix;
  const folders = (env.PATH ?? env.Path ?? "").split(delimiter).filter(Boolean);
  if (!windows) return folders.map((folder) => join(folder, "dayone")).find(exists) ?? null;
  if (env.APPDATA) folders.push(join(env.APPDATA, "npm"));
  const inside = ["dayone.exe", "node_modules/@dayone/cli/node_modules/@dayone/cli-win32-x64/dayone.exe", "node_modules/@dayone/cli-win32-x64/dayone.exe"];
  return folders.flatMap((folder) => inside.map((path) => join(folder, path))).find(exists) ?? null;
}

export function envFor(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return { ...passEnv(env, /^(dayone_.*|do_not_track)$/i), DAYONE_NO_UPDATE_NOTIFIER: "1" };
}

export function runner(env: NodeJS.ProcessEnv): Run {
  return async (args, { input, timeout = QUICK_MS } = {}) => {
    const program = findDayOne(env);
    if (!program) throw new DayOneError(MISSING);
    const { error, stdout, stderr } = await launch(program, args, envFor(env), { input, timeout });
    if (error) {
      const words = wordsFor(error, stderr);
      throw new DayOneError(words, words.startsWith(SAID));
    }
    return stdout;
  };
}

function wordsFor(error: NonNullable<Ran["error"]>, stderr: string): string {
  if (error.code === "ENOENT") return MISSING;
  if (error.killed) return "Day One’s command line tool took too long to answer";
  if (/auth login|not (signed|logged) in|unauthori[sz]ed/i.test(stderr)) return SIGNED_OUT;
  const last = stderr.trim().split("\n").at(-1)?.trim().slice(0, 200);
  return last ? `${SAID}${last}` : "Day One’s command line tool stopped without a word";
}
