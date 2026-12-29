import { existsSync, realpathSync, watch, type FSWatcher } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { ConfigState, DashboardConfig } from "../shared/schema.ts";
import { loadConfig, readConfig, type Problem } from "./config.ts";
import { replaceFile } from "./replace-file.ts";

// `state` is the copy screens may see; `config` is the full config, secrets included.
type Listener = (state: ConfigState, config: DashboardConfig | null) => void;
type Env = Record<string, string | undefined>;

// Holds the dashboard config and reloads it when the file changes on disk.
// A part of the file Marquee cannot use is noted in `problems` and the rest
// stands (config.ts). A file it cannot read at all keeps the last good config
// and reports the errors beside it, so a slip shows a banner on the wall
// instead of a blank screen. A copy of the last good file is kept on disk, for
// a wall that starts while the file is broken.
const LAST_GOOD = "dashboard.last.yaml";

export class ConfigStore {
  #path: string;
  #env: Env;
  #state: ConfigState = { config: null, errors: ["Not loaded yet"], loadedAt: new Date(0).toISOString() };
  #config: DashboardConfig | null = null;
  #problems: Problem[] = [];
  #backup: string | null = null;
  #listeners = new Set<Listener>();
  #watcher: FSWatcher | null = null;
  #timer: NodeJS.Timeout | null = null;
  #kept: string | null = null;
  // The file as last read, to tell a save from the echo of our own edit.
  #text: string | undefined;
  // Edits run one after another, so two screens saving at once each see the
  // other's change instead of overwriting it.
  #edits: Promise<unknown> = Promise.resolve();

  // `keep` is whether to write the last good copy, which the tracked example
  // needs none of.
  constructor(path: string, env: Env, { keep = false }: { keep?: boolean } = {}) {
    this.#path = path;
    this.#env = env;
    if (keep) this.#backup = join(dirname(path), LAST_GOOD);
  }

  // Safe to send to a browser: secrets stripped.
  get state(): ConfigState {
    return this.#state;
  }

  // The whole config, for the server's own use only.
  get config(): DashboardConfig | null {
    return this.#config;
  }

  // What the file says that Marquee could not use, and the keys it lacks.
  get problems(): readonly Problem[] {
    return this.#problems;
  }

  // dashboard.yaml itself.
  get path(): string {
    return this.#path;
  }

  // The folder dashboard.yaml sits in. Paths inside the config resolve from here.
  get dir(): string {
    return dirname(this.#path);
  }

  async reload(): Promise<ConfigState> {
    const result = await loadConfig(this.#path, this.#env);
    this.#text = result.text;
    if (result.ok) {
      this.#config = result.config;
      this.#problems = result.problems;
      if (this.#backup && result.text !== undefined && result.text !== this.#kept) {
        this.#kept = result.text;
        await replaceFile(this.#backup, result.text).catch(() => undefined);
      }
      this.#state = { config: result.clientConfig, errors: [], loadedAt: new Date().toISOString() };
    } else {
      this.#problems = [];
      const last = this.#config === null && this.#backup ? await loadConfig(this.#backup, this.#env) : null;
      if (last?.ok) this.#config = last.config;
      this.#state = { config: last?.ok ? last.clientConfig : this.#state.config, errors: result.errors, loadedAt: new Date().toISOString() };
    }
    for (const listener of this.#listeners) listener(this.#state, this.#config);
    return this.#state;
  }

  // Rewrites dashboard.yaml through `change`, but only when that brings no new
  // problem, then reloads so every screen updates straight away. A problem the
  // file has already does not stand in the way, and neither does a key still
  // to be pasted.
  edit(change: (text: string) => { ok: true; text: string } | { ok: false; error: string }): Promise<{ ok: true } | { ok: false; error: string }> {
    const run = this.#edits.then(() => this.#edit(change));
    this.#edits = run.catch(() => undefined);
    return run;
  }

  async #edit(change: (text: string) => { ok: true; text: string } | { ok: false; error: string }): Promise<{ ok: true } | { ok: false; error: string }> {
    const current = await readFile(this.#path, "utf8");
    const result = change(current);
    if (!result.ok) return result;
    const [before, after] = [readConfig(current, this.#env), readConfig(result.text, this.#env)];
    if (!after.ok) return { ok: false, error: `The change would break dashboard.yaml: ${after.errors[0] ?? "unknown error"}` };
    const known = new Set(before.ok ? before.problems.map((problem) => problem.note) : []);
    const fresh = after.problems.find((problem) => problem.kind !== "key" && !known.has(problem.note));
    if (fresh) return { ok: false, error: fresh.note };
    // A file mounted on its own into a container cannot be moved over.
    await replaceFile(this.#path, result.text).catch(() => writeFile(this.#path, result.text, "utf8"));
    await this.reload();
    return { ok: true };
  }

  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  // Watches the folder: many editors, and `edit` here, save by putting a new
  // file in the old one's place, and outside Windows a watch on the file would
  // go with the old one. Editors save in bursts, so wait for the burst to end.
  watch(): void {
    const target = existsSync(this.#path) ? realpathSync(this.#path) : this.#path;
    this.#watcher = watch(dirname(target), (_event, file) => {
      if (file !== basename(target)) return;
      if (this.#timer) clearTimeout(this.#timer);
      this.#timer = setTimeout(() => void this.#look(), 150);
    });
  }

  // An edit from the wall has reloaded already by the time the watch sees it.
  async #look(): Promise<void> {
    const text = await readFile(this.#path, "utf8").catch(() => undefined);
    if (text === undefined || text !== this.#text) await this.reload();
  }

  close(): void {
    this.#watcher?.close();
    if (this.#timer) clearTimeout(this.#timer);
  }
}
