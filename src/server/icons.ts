// Icons from the dashboard-icons set (github.com/homarr-labs/dashboard-icons),
// asked for by name as `icon: sonarr`. The server fetches each icon once and
// keeps it in memory, so screens load icons from Marquee itself and a name
// that does not exist costs one request per hour.

const SOURCE = "https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons";
const MISS_TTL = 60 * 60 * 1000;
const MAX_BYTES = 256 * 1024;

export type Icon = { body: Uint8Array<ArrayBuffer>; type: string };

export const isIconName = (name: string) => /^[a-z0-9][a-z0-9-]{0,63}$/.test(name);

export class IconCache {
  #icons = new Map<string, Icon>();
  #misses = new Map<string, number>();
  #pending = new Map<string, Promise<Icon | null>>();
  #fetch: typeof fetch;

  constructor(fetcher: typeof fetch = fetch) {
    this.#fetch = fetcher;
  }

  async get(name: string): Promise<Icon | null> {
    if (!isIconName(name)) return null;
    const hit = this.#icons.get(name);
    if (hit) return hit;
    const missed = this.#misses.get(name);
    if (missed !== undefined && Date.now() - missed < MISS_TTL) return null;
    let pending = this.#pending.get(name);
    if (!pending) {
      pending = this.#load(name).finally(() => this.#pending.delete(name));
      this.#pending.set(name, pending);
    }
    return pending;
  }

  async #load(name: string): Promise<Icon | null> {
    // SVG first, since it stays sharp at any tile size; some icons are PNG only.
    for (const [folder, type] of [["svg", "image/svg+xml"], ["png", "image/png"]] as const) {
      try {
        const response = await this.#fetch(`${SOURCE}/${folder}/${name}.${folder}`, { signal: AbortSignal.timeout(8000) });
        if (!response.ok) continue;
        const body = new Uint8Array(await response.arrayBuffer());
        if (body.byteLength === 0 || body.byteLength > MAX_BYTES) continue;
        const icon = { body, type };
        this.#icons.set(name, icon);
        return icon;
      } catch {
        // A network failure is not a missing icon: try again next time.
        return null;
      }
    }
    this.#misses.set(name, Date.now());
    return null;
  }
}
