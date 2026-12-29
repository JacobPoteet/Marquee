import { copyFileSync, existsSync, readFileSync, watch, writeFileSync, type FSWatcher } from "node:fs";
import { basename, dirname } from "node:path";
import { parseEnv } from "node:util";
import { setEnv } from "./env-sync.ts";

type Env = Record<string, string | undefined>;

// The .env beside your config, and the environment it fills. As with Node's
// own loader, a variable already set when Marquee starts wins over the file.
// Unlike it, a change to the file takes effect at once, whether someone edits
// it by hand or pastes a key into the app.
export class EnvFile {
  #path: string;
  #env: Env;
  // Names set outside the file, which it never changes.
  #outside: ReadonlySet<string>;
  #mine = new Set<string>();
  #watcher: FSWatcher | null = null;
  #timer: NodeJS.Timeout | null = null;

  constructor(path: string, env: Env) {
    this.#path = path;
    this.#env = env;
    this.#outside = new Set(Object.keys(env).filter((name) => env[name] !== undefined));
    this.load();
  }

  get env(): Env {
    return this.#env;
  }

  // The names in the file, in its order.
  get names(): string[] {
    return Object.keys(parseEnv(this.#text()));
  }

  // Whether something other than the file sets this name.
  isOutside(name: string): boolean {
    return this.#outside.has(name);
  }

  // Reads the file into the environment, and says whether that changed it.
  load(): boolean {
    const next = parseEnv(this.#text());
    let changed = false;
    for (const name of this.#mine) {
      if (name in next) continue;
      delete this.#env[name];
      this.#mine.delete(name);
      changed = true;
    }
    for (const [name, value] of Object.entries(next)) {
      if (this.#outside.has(name)) continue;
      this.#mine.add(name);
      if (this.#env[name] === value) continue;
      this.#env[name] = value;
      changed = true;
    }
    return changed;
  }

  // Sets one value in the file and the environment. The file as it was stays
  // beside it as .env.bak.
  set(name: string, value: string): void {
    if (this.#outside.has(name)) throw new Error(`${name} is set outside Marquee, so change it there`);
    const text = setEnv(this.#text(), name, value);
    if (existsSync(this.#path)) copyFileSync(this.#path, `${this.#path}.bak`);
    // For its owner alone, where the system has such a thing.
    writeFileSync(this.#path, text, { encoding: "utf8", mode: 0o600 });
    this.load();
  }

  // Watches the folder, since the file may not be there yet, and since many
  // editors save by putting a new file in its place.
  watch(changed: () => void): void {
    this.#watcher = watch(dirname(this.#path), (_event, file) => {
      if (file !== basename(this.#path)) return;
      if (this.#timer) clearTimeout(this.#timer);
      this.#timer = setTimeout(() => this.load() && changed(), 150);
    });
  }

  close(): void {
    this.#watcher?.close();
    if (this.#timer) clearTimeout(this.#timer);
  }

  #text(): string {
    return existsSync(this.#path) ? readFileSync(this.#path, "utf8").replace(/^\uFEFF/, "") : "";
  }
}
