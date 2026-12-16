import { watch, type FSWatcher } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { ConfigState, DashboardConfig } from "../shared/schema.ts";
import { loadConfig, parseConfig } from "./config.ts";

// `state` is the copy screens may see; `config` is the full config, secrets included.
type Listener = (state: ConfigState, config: DashboardConfig | null) => void;
type Env = Record<string, string | undefined>;

// Holds the dashboard config and reloads it when the file changes on disk.
// A broken edit keeps the last good config and reports the errors beside it,
// so a typo shows a banner on the wall instead of a blank screen.
export class ConfigStore {
  #path: string;
  #env: Env;
  #state: ConfigState = { config: null, errors: ["Not loaded yet"], loadedAt: new Date(0).toISOString() };
  #config: DashboardConfig | null = null;
  #listeners = new Set<Listener>();
  #watcher: FSWatcher | null = null;
  #timer: NodeJS.Timeout | null = null;
  // Edits run one after another, so two screens saving at once each see the
  // other's change instead of overwriting it.
  #edits: Promise<unknown> = Promise.resolve();

  constructor(path: string, env: Env) {
    this.#path = path;
    this.#env = env;
  }

  // Safe to send to a browser: secrets stripped.
  get state(): ConfigState {
    return this.#state;
  }

  // The whole config, for the server's own use only.
  get config(): DashboardConfig | null {
    return this.#config;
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
    if (result.ok) {
      this.#config = result.config;
      this.#state = { config: result.clientConfig, errors: [], loadedAt: new Date().toISOString() };
    } else {
      this.#state = { config: this.#state.config, errors: result.errors, loadedAt: new Date().toISOString() };
    }
    for (const listener of this.#listeners) listener(this.#state, this.#config);
    return this.#state;
  }

  // Rewrites dashboard.yaml through `change`, but only when the result is a
  // valid config, then reloads so every screen updates straight away.
  edit(change: (text: string) => { ok: true; text: string } | { ok: false; error: string }): Promise<{ ok: true } | { ok: false; error: string }> {
    const run = this.#edits.then(() => this.#edit(change));
    this.#edits = run.catch(() => undefined);
    return run;
  }

  async #edit(change: (text: string) => { ok: true; text: string } | { ok: false; error: string }): Promise<{ ok: true } | { ok: false; error: string }> {
    const current = await readFile(this.#path, "utf8");
    const result = change(current);
    if (!result.ok) return result;
    const parsed = parseConfig(result.text, this.#env);
    if (!parsed.ok) return { ok: false, error: `The change would break dashboard.yaml: ${parsed.errors[0] ?? "unknown error"}` };
    await writeFile(this.#path, result.text, "utf8");
    await this.reload();
    return { ok: true };
  }

  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  // Editors save in bursts (truncate, write, rename), so wait for the burst to end.
  watch(): void {
    this.#watcher = watch(this.#path, () => {
      if (this.#timer) clearTimeout(this.#timer);
      this.#timer = setTimeout(() => void this.reload(), 150);
    });
  }

  close(): void {
    this.#watcher?.close();
    if (this.#timer) clearTimeout(this.#timer);
  }
}
