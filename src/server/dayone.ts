import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { posix, win32 } from "node:path";
import { z } from "zod";
import type { Passage, Run as Words } from "../shared/daily.ts";
import type { DayOneJournal } from "../shared/journal.ts";

// Day One's own command line tool, @dayone/cli, which holds the sign-in and
// the encryption key, so Marquee never sees either. It saves an entry on this
// machine at once and sends it on the next `dayone sync`.

// An error in words for the wall.
export class DayOneError extends Error {}

const MISSING = "Day One’s command line tool is not on this PC. Install it with npm install -g @dayone/cli";
const SIGNED_OUT = "Day One is signed out on this PC. Run dayone setup in a terminal";
const EMPTY = "Day One has no journals on this PC yet. Run dayone sync in a terminal";

const QUICK_MS = 20_000;
// The first sync brings down every journal, which can take a while.
const SYNC_MS = 10 * 60_000;

export type Run = (args: string[], options?: { input?: string; timeout?: number }) => Promise<string>;

// `title` heads the entry and `passage` is quoted under the words.
export type Entry = { id: string; journal: string; at: string; zone: string; text: string; tag?: string; title?: string; passage?: Passage };
export type Queued = { id: string; status: string; problem: string | null };

const journals = z.object({ items: z.array(z.looseObject({ id: z.string(), name: z.string().nullish() })) });
const written = z.object({ outbox_id: z.string() });
const outbox = z.object({ items: z.array(z.looseObject({ id: z.string(), status: z.string(), last_error: z.string().nullish() })) });

export class DayOne {
  #run: Run;

  constructor(run: Run = runner(process.env)) {
    this.#run = run;
  }

  async journals(): Promise<DayOneJournal[]> {
    const { items } = read(journals, await this.#run(["list", "journals"]));
    const named = items.flatMap(({ id, name }) => (name?.trim() ? [{ id, name: name.trim() }] : []));
    if (named.length === 0) throw new DayOneError(EMPTY);
    return named;
  }

  // The journal the config names, by its id or its name.
  async journal(wanted: string): Promise<DayOneJournal> {
    const all = await this.journals();
    const found = all.find(({ id }) => id === wanted) ?? all.find(({ name }) => name.toLowerCase() === wanted.trim().toLowerCase());
    if (!found) throw new DayOneError(`Day One has no journal called ${wanted}`);
    return found;
  }

  // Saves an entry on this machine and queues it. The words go in through
  // stdin, since every program can read another's arguments. Saving the same
  // id again before it is sent replaces it, so a retry never makes two.
  async write(entry: Entry): Promise<string> {
    const args = ["entry", "write", "--journal-id", entry.journal, "--entry-id", entry.id, "--date", entry.at, "--time-zone", entry.zone, "--body-stdin"];
    if (entry.tag) args.push(`--tag=${entry.tag}`);
    return read(written, await this.#run(args, { input: bodyOf(entry) })).outbox_id;
  }

  // What is still waiting to be sent, or was turned down.
  async queued(): Promise<Queued[]> {
    const { items } = read(outbox, await this.#run(["outbox", "list"]));
    return items.map(({ id, status, last_error }) => ({ id, status, problem: last_error ?? null }));
  }

  // A sync can say it went well with no network at all, so its answer is
  // left alone: only `queued` tells what was sent.
  async sync(): Promise<void> {
    await this.#run(["sync"], { timeout: SYNC_MS });
  }

  async retry(id: string): Promise<void> {
    await this.#run(["outbox", "retry", "--id", id]);
  }
}

function bodyOf({ title, text, passage }: Entry): string {
  return [title && `# ${plain(title.replace(/\s+/g, " ").trim())}`, markdownOf(text), passage && quoteOf(passage)].filter(Boolean).join("\n\n");
}

// The passage as one block quote, in the order the daily page shows it. Its
// title is left out, since it heads the entry.
export function quoteOf({ epigraph, source, body }: Passage): string {
  const blocks = [...epigraph.map((runs) => ({ kind: "text", runs })), { kind: "text", runs: source }, ...body];
  let quote = "";
  let before = "";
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

// Only what the CLI needs to find its files and the network. Marquee's own
// environment holds every key in .env.
const PASSED = /^(path|pathext|home|user|username|userprofile|appdata|localappdata|programdata|systemroot|systemdrive|windir|comspec|temp|tmp|tmpdir|lang|lc_.*|xdg_.*|dbus_session_bus_address|(https?|all|no)_proxy|ssl_cert_.*|dayone_.*|do_not_track)$/i;

export function envFor(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return { ...Object.fromEntries(Object.entries(env).filter(([name]) => PASSED.test(name))), DAYONE_NO_UPDATE_NOTIFIER: "1" };
}

export function runner(env: NodeJS.ProcessEnv): Run {
  return (args, { input, timeout = QUICK_MS } = {}) =>
    new Promise((resolve, reject) => {
      const program = findDayOne(env);
      if (!program) return reject(new DayOneError(MISSING));
      // MARQUEE_DAYONE may name a script, such as the stand-in the tests use.
      const script = /\.[cm]?[jt]s$/.test(program);
      const child = execFile(
        script ? process.execPath : program,
        script ? [program, ...args] : args,
        { env: { ...envFor(env), ...(script ? { ELECTRON_RUN_AS_NODE: "1" } : {}) }, timeout, windowsHide: true, maxBuffer: 64 * 1024 * 1024 },
        (error, stdout, stderr) => (error ? reject(new DayOneError(wordsFor(error, stderr))) : resolve(stdout)),
      );
      // A program that stops before it reads breaks the pipe; its exit says why.
      child.stdin?.on("error", () => undefined);
      child.stdin?.end(input ?? "");
    });
}

function wordsFor(error: Error & { code?: unknown; killed?: boolean }, stderr: string): string {
  if (error.code === "ENOENT") return MISSING;
  if (error.killed) return "Day One’s command line tool took too long to answer";
  if (/auth login|not (signed|logged) in|unauthori[sz]ed/i.test(stderr)) return SIGNED_OUT;
  const last = stderr.trim().split("\n").at(-1)?.trim().slice(0, 200);
  return last ? `Day One said: ${last}` : "Day One’s command line tool stopped without a word";
}
