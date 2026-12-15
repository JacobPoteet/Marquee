// A bookmark's icon, from the site itself. The server reads the page's head
// for the icons it lists, tries the best first, and keeps what loads in
// memory, so screens load icons from Marquee and the site sees one visit per
// icon however many screens show it.

export type Favicon = { body: Uint8Array<ArrayBuffer>; type: string };

const AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
const PAGE_BYTES = 512 * 1024;
const ICON_BYTES = 512 * 1024;
// A site with no icon that loads is asked again after this long.
const RETRY_MS = 60 * 60_000;

export class FaviconCache {
  #hits = new Map<string, Favicon>();
  #misses = new Map<string, number>();
  #pending = new Map<string, Promise<Favicon | null>>();
  #fetch: typeof fetch;
  #now: () => number;

  constructor(fetcher: typeof fetch = fetch, now: () => number = Date.now) {
    this.#fetch = fetcher;
    this.#now = now;
  }

  async get(pageUrl: string): Promise<Favicon | null> {
    const hit = this.#hits.get(pageUrl);
    if (hit) return hit;
    const missed = this.#misses.get(pageUrl);
    if (missed !== undefined && this.#now() - missed < RETRY_MS) return null;
    let pending = this.#pending.get(pageUrl);
    if (!pending) {
      pending = this.#find(pageUrl).finally(() => this.#pending.delete(pageUrl));
      this.#pending.set(pageUrl, pending);
    }
    return pending;
  }

  async #find(pageUrl: string): Promise<Favicon | null> {
    let candidates: string[] = [];
    let base = pageUrl;
    try {
      const response = await this.#fetch(pageUrl, { redirect: "follow", signal: AbortSignal.timeout(5000), headers: { "user-agent": AGENT, accept: "text/html" } });
      base = response.url || pageUrl;
      if (response.ok && response.body) candidates = iconCandidates(await readText(response.body, PAGE_BYTES), base);
    } catch {
      // The page did not load; the usual places may still have an icon.
    }
    const origin = new URL(base).origin;
    const fallbacks = [`${origin}/apple-touch-icon.png`, `${origin}/favicon.ico`];
    if (new URL(pageUrl).origin !== origin) fallbacks.push(`${new URL(pageUrl).origin}/favicon.ico`);
    for (const url of [...new Set([...candidates, ...fallbacks])]) {
      const icon = await this.#image(url);
      if (icon) {
        this.#hits.set(pageUrl, icon);
        this.#misses.delete(pageUrl);
        return icon;
      }
    }
    this.#misses.set(pageUrl, this.#now());
    return null;
  }

  async #image(url: string): Promise<Favicon | null> {
    try {
      const response = await this.#fetch(url, { redirect: "follow", signal: AbortSignal.timeout(5000), headers: { "user-agent": AGENT, accept: "image/*" } });
      const type = (response.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
      if (!response.ok || !type.startsWith("image/")) return null;
      const body = new Uint8Array(await response.arrayBuffer());
      if (body.byteLength === 0 || body.byteLength > ICON_BYTES) return null;
      return { body, type };
    } catch {
      return null;
    }
  }
}

// The icons a page's head lists, best first: a touch icon (large and in
// colour), then the largest sized icon, then an SVG, then the rest. Mask
// icons are one colour, so they are left out.
export function iconCandidates(html: string, pageUrl: string): string[] {
  const end = html.search(/<\/head>/i);
  const head = end >= 0 ? html.slice(0, end) : html;
  const found: Array<{ url: string; score: number }> = [];
  for (const tag of head.match(/<link\b[^>]*>/gi) ?? []) {
    const rel = (attr(tag, "rel") ?? "").toLowerCase().split(/\s+/);
    if (!rel.some((r) => r === "icon" || r.startsWith("apple-touch-icon"))) continue;
    const href = attr(tag, "href");
    if (!href) continue;
    let url: string;
    try {
      url = new URL(decode(href), pageUrl).toString();
    } catch {
      continue;
    }
    const sizes = attr(tag, "sizes") ?? "";
    const px = Math.max(0, ...[...sizes.matchAll(/(\d+)x\d+/gi)].map((m) => Number(m[1])));
    const svg = /\.svg(\?|$)/i.test(url) || /svg/i.test(attr(tag, "type") ?? "");
    const touch = rel.some((r) => r.startsWith("apple-touch-icon"));
    found.push({ url, score: (touch ? 10_000 : 0) + (svg ? 5_000 : 0) + px });
  }
  return found.sort((a, b) => b.score - a.score).map((f) => f.url);
}

function attr(tag: string, name: string): string | undefined {
  return tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"))?.slice(1).find((v) => v !== undefined);
}

function decode(text: string): string {
  return text.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

async function readText(body: ReadableStream<Uint8Array>, limit: number): Promise<string> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < limit) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
  }
  await reader.cancel().catch(() => {});
  return new TextDecoder().decode(Buffer.concat(chunks));
}
