import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { SourceMap } from "node:module";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { cleanMessage, EFFECT, framesOf, knownName, PAGE_KINDS, shapeOf, type FaultKind } from "../shared/faults.ts";
import { widgetTypes } from "../widgets/schemas.ts";
import { replaceFile } from "./replace-file.ts";

// Marquee's own errors: one entry per bug in faults.json beside the config,
// and one GitHub issue each when .env has MARQUEE_REPORT_TOKEN.
//
// The repository is public and the wall shows a home network, so an issue
// holds the error's type, the line in our source, the version and counts. The
// message and stack stay in the file; `npm run fault` prints them. An error
// that passed through the journal's code keeps no message at all.

const entry = z.object({
  kind: z.enum(Object.keys(EFFECT) as [FaultKind, ...FaultKind[]]),
  name: z.string(),
  place: z.string(),
  where: z.string(),
  message: z.string(),
  stack: z.array(z.string()),
  count: z.number(),
  firstVersion: z.string(),
  lastVersion: z.string(),
  firstSeen: z.string(),
  lastSeen: z.string(),
  // The count the issue last showed, when GitHub was last asked, and when the
  // issue was opened.
  told: z.number().default(0),
  askedAt: z.string().nullable().default(null),
  filedAt: z.string().nullable().default(null),
  issue: z.number().nullable().default(null),
});
export type Entry = z.infer<typeof entry>;
const file = z.object({ faults: z.record(z.string(), entry) });

export const pageReport = z.object({ kind: z.enum(PAGE_KINDS), place: z.string().max(40), name: z.string().max(60), message: z.string().max(2000), stack: z.string().max(8000) });

export type Sighting = { kind: FaultKind; place: string; error: { name: string; message: string; stack?: string }; fromPage?: boolean };

export const REPO = "JacobPoteet/Marquee";
const API = `https://api.github.com/repos/${REPO}/issues`;
// The same bug counts once in this long, however often a timer trips over it.
const REPEAT_MS = 10 * 60_000;
const ASK_MS = 60 * 60_000;
const SEND_MS = 8_000;
export const MAX_ISSUES_A_DAY = 5;
const MAX_ENTRIES = 200;

const PRIVATE_CODE = /src\/(?:server\/(?:journal|dayone|entries|entry-text|proofread)|client\/daily\/|widgets\/journal\/|shared\/journal)/;
const SECRET_NAME = /TOKEN|KEY|PASSWORD|SECRET|CODE|^CAL_/;

type Options = {
  // Null keeps them in memory, beside the example config.
  path: string | null;
  version: string;
  // ISO time of the build, or null in dev, where nothing is filed.
  built: string | null;
  clientRoot?: string | null;
  env?: Record<string, string | undefined>;
  now?: () => number;
  send?: typeof fetch;
};

export class Faults {
  #options: Options & { env: Record<string, string | undefined>; now: () => number; send: typeof fetch };
  #entries = new Map<string, Entry>();
  #loaded: Promise<void> | null = null;
  // One thing at a time, so two sightings never file two issues.
  #work: Promise<void> = Promise.resolve();
  #last = new Map<string, number>();
  #maps = new Map<string, Promise<SourceMap | null>>();

  constructor(options: Options) {
    this.#options = { env: process.env, now: Date.now, send: fetch, ...options };
  }

  get entries(): ReadonlyMap<string, Entry> {
    return this.#entries;
  }

  // Counts one sighting and tells GitHub. Never rejects.
  note(sighting: Sighting): Promise<void> {
    return this.#queue(async () => {
      const id = await this.#count(sighting);
      if (id) await this.#tell(id);
    });
  }

  // Whatever the last run could not send: an engine that stopped mid-way, a
  // network that was down, or a token added since.
  catchUp(): Promise<void> {
    return this.#queue(async () => {
      await this.#load();
      for (const [id, seen] of this.#entries) if (seen.issue === null || seen.told < seen.count) await this.#tell(id);
    });
  }

  #queue(work: () => Promise<void>): Promise<void> {
    this.#work = this.#work.then(work).catch((error: unknown) => console.warn(`faults: ${error instanceof Error ? error.message : String(error)}`));
    return this.#work;
  }

  #load(): Promise<void> {
    const { path } = this.#options;
    this.#loaded ??= (async () => {
      if (!path) return;
      const text = await readFile(path, "utf8").catch(() => null);
      if (text === null) return;
      try {
        this.#entries = new Map(Object.entries(file.parse(JSON.parse(text)).faults));
      } catch {
        // Worth less than a working reporter: start again.
        console.warn("faults: faults.json cannot be read, so it starts afresh");
      }
    })();
    return this.#loaded;
  }

  async #save(): Promise<void> {
    if (this.#options.path) await replaceFile(this.#options.path, `${JSON.stringify({ faults: Object.fromEntries(this.#entries) }, null, 2)}\n`);
  }

  async #count({ kind, place, error, fromPage = false }: Sighting): Promise<string | null> {
    await this.#load();
    const stack = await Promise.all(framesOf(error.stack ?? "").map((frame) => this.#read(frame, fromPage)));
    const where = stack.find((frame) => frame.startsWith("src/")) ?? "";
    const name = fromPage ? knownName(error.name) : /^[A-Za-z]{1,40}$/.test(error.name) ? error.name : "Error";
    // By file and not by line, which moves with every release.
    const id = createHash("sha256").update([name, where.split(":")[0], shapeOf(error.message)].join("|")).digest("hex").slice(0, 8);
    const now = this.#options.now();
    if (now - (this.#last.get(id) ?? -Infinity) < REPEAT_MS) return null;
    this.#last.set(id, now);

    const at = new Date(now).toISOString();
    const known = this.#entries.get(id);
    if (!known) this.#makeRoom();
    const { version } = this.#options;
    this.#entries.set(id, {
      told: 0,
      askedAt: null,
      filedAt: null,
      issue: null,
      firstVersion: version,
      firstSeen: at,
      ...known,
      kind,
      name,
      place: place === "wall" || place === "engine" || (widgetTypes as string[]).includes(place) ? place : "wall",
      where,
      message: stack.some((frame) => PRIVATE_CODE.test(frame)) ? "(left out: it passed through the journal)" : this.#redact(cleanMessage(error.message)),
      stack,
      count: (known?.count ?? 0) + 1,
      lastVersion: version,
      lastSeen: at,
    });
    await this.#save();
    return id;
  }

  // The oldest goes first, and one with an issue after those without.
  #makeRoom(): void {
    if (this.#entries.size < MAX_ENTRIES) return;
    const [oldest] = [...this.#entries].sort(([, a], [, b]) => Number(a.issue !== null) - Number(b.issue !== null) || a.lastSeen.localeCompare(b.lastSeen));
    if (oldest) this.#entries.delete(oldest[0]);
  }

  #redact(message: string): string {
    let clean = message;
    for (const [name, value] of Object.entries(this.#options.env)) if (value && value.length >= 6 && SECRET_NAME.test(name)) clean = clean.replaceAll(value, "(secret)");
    return clean;
  }

  // A frame as a place in our source: "src/widgets/sports/View.tsx:115:9". The
  // builds ship their maps, so a minified frame reads the same as a checkout's.
  async #read(frame: string, fromPage: boolean): Promise<string> {
    const at = /((?:file:\/\/\/|https?:\/\/|[A-Za-z]:[\\/]|\/)?[^\s()]*):(\d+):(\d+)\)?$/.exec(frame);
    if (!at) return "(unknown)";
    const [, path = "", line, column] = at;
    const { clientRoot } = this.#options;
    const asset = /^https?:.*\/assets\/([\w.-]+\.js)$/.exec(path)?.[1];
    const map = asset && clientRoot ? join(clientRoot, "assets", `${basename(asset)}.map`) : !fromPage && /\/dist\/.*\.mjs$/.test(path) ? `${path.startsWith("file:") ? fileURLToPath(path) : path}.map` : null;
    if (map) {
      const origin = (await this.#map(map))?.findEntry(Number(line) - 1, Number(column) - 1);
      if (origin && "originalSource" in origin) return `${inRepo(origin.originalSource) ?? "(unknown)"}:${origin.originalLine + 1}:${origin.originalColumn + 1}`;
      return `${basename(path)}:${line}:${column}`;
    }
    // Straight from source: the checkout's server, or Vite's page in dev.
    const source = inRepo(path);
    return source ? `${source}:${line}:${column}` : `${basename(path)}:${line}:${column}`;
  }

  #map(path: string): Promise<SourceMap | null> {
    let map = this.#maps.get(path);
    if (!map) {
      map = readFile(path, "utf8").then((text) => new SourceMap(JSON.parse(text)), () => null);
      this.#maps.set(path, map);
    }
    return map;
  }

  // Files the entry's issue, or brings it up to date, once an hour at most.
  async #tell(id: string): Promise<void> {
    const { built, now } = this.#options;
    const token = this.#options.env.MARQUEE_REPORT_TOKEN?.trim();
    const seen = this.#entries.get(id);
    if (!seen || !token || !built) return;
    if (seen.askedAt && now() - Date.parse(seen.askedAt) < ASK_MS) return;
    const at = new Date(now()).toISOString();
    if (seen.issue === null && [...this.#entries.values()].filter(({ filedAt }) => filedAt?.slice(0, 10) === at.slice(0, 10)).length >= MAX_ISSUES_A_DAY) return;
    // Kept before the call, so a crash loop cannot ask at every start.
    seen.askedAt = at;
    await this.#save();

    if (seen.issue === null) {
      const made = await this.#call(API, "POST", token, { title: titleOf(id, seen), body: bodyOf(id, seen), labels: ["bug", "auto-report"] });
      if (typeof made.number !== "number") throw new Error("GitHub answered without an issue number");
      Object.assign(seen, { issue: made.number, filedAt: at, told: seen.count });
      return this.#save();
    }
    const url = `${API}/${seen.issue}`;
    const issue = await this.#call(url, "GET", token);
    const back = cameBack(issue, built);
    if (issue.state === "open" || back) {
      const body = withTable(typeof issue.body === "string" ? issue.body : "", tableOf(seen));
      await this.#call(url, "PATCH", token, back ? { body, state: "open" } : { body });
      if (back) await this.#call(`${url}/comments`, "POST", token, { body: `This came back in v${seen.lastVersion}, a build made after the issue was closed.` });
    }
    seen.told = seen.count;
    return this.#save();
  }

  async #call(url: string, method: string, token: string, body?: unknown): Promise<Record<string, unknown>> {
    const response = await this.#options.send(url, {
      method,
      headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "content-type": "application/json", "user-agent": "marquee", "x-github-api-version": "2022-11-28" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(SEND_MS),
    });
    if (!response.ok) throw new Error(`GitHub answered ${response.status} to an error report`);
    return (await response.json()) as Record<string, unknown>;
  }
}

// The path from the repository's root, whatever folder a checkout or a build
// machine kept it in.
const inRepo = (path: string): string | null => /(?:^|[\\/])((?:src|node_modules)[\\/][\w@.\\/-]+)$/.exec(path)?.[1]?.replaceAll("\\", "/") ?? null;

const START = "<!-- fault:start -->";
const END = "<!-- fault:end -->";

export function tableOf(seen: Entry): string {
  const rows = [
    ["Effect", EFFECT[seen.kind]],
    ["Error", `\`${seen.name}\``],
    ["Part", seen.place],
    ["Where", seen.where ? `\`${seen.where}\`` : "Outside Marquee's own source"],
    ["Seen", seen.count === 1 ? "Once" : `${seen.count} times`],
    ["First seen", `${seen.firstSeen.slice(0, 10)} in v${seen.firstVersion}`],
    ["Last seen", `${seen.lastSeen.slice(0, 10)} in v${seen.lastVersion}`],
  ];
  return [START, "| | |", "| --- | --- |", ...rows.map(([name, value]) => `| ${name} | ${value} |`), END].join("\n");
}

export const titleOf = (id: string, seen: Entry): string => `[Auto] ${seen.name} in ${seen.where.split(":")[0] || seen.place} (${id})`;

export const bodyOf = (id: string, seen: Entry): string => `${tableOf(seen)}\n\nMarquee filed this. The message and stack stay on the PC that hit it; read them there with \`npm run fault ${id}\`.\n`;

// The body with its table replaced and your notes left alone.
export function withTable(body: string, table: string): string {
  const from = body.indexOf(START);
  const to = body.indexOf(END);
  return from === -1 || to < from ? body : body.slice(0, from) + table + body.slice(to + END.length);
}

// Whether a closed issue's fix did not hold: this build was made after it was
// closed as done. An issue closed as not planned stays closed.
export const cameBack = (issue: Record<string, unknown>, built: string): boolean =>
  issue.state === "closed" && issue.state_reason !== "not_planned" && issue.state_reason !== "duplicate" && typeof issue.closed_at === "string" && Date.parse(built) > Date.parse(issue.closed_at);
