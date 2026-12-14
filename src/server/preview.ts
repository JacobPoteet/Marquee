// Reads a page's name and icon so a pasted link becomes a named bookmark.

export type Preview = { name: string; icon: string };

const MAX_BYTES = 512 * 1024;

export async function fetchPreview(url: string): Promise<Preview> {
  const fallback = fallbackPreview(url);
  try {
    const response = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(5000),
      headers: { "user-agent": "Mozilla/5.0 (compatible; Marquee dashboard)", accept: "text/html" },
    });
    if (!response.ok || !response.body) return fallback;
    const html = await readCapped(response.body, MAX_BYTES);
    return extractPreview(html, response.url || url);
  } catch {
    return fallback;
  }
}

// Pulls the title and icon out of a page's head. A title like
// "Monarch Money | Personal Finance" keeps only the part before the separator.
export function extractPreview(html: string, pageUrl: string): Preview {
  const fallback = fallbackPreview(pageUrl);
  const end = html.search(/<\/head>/i);
  const head = end >= 0 ? html.slice(0, end) : html;

  const site = attr(head, /<meta[^>]+property=["']og:site_name["'][^>]*>/i, "content");
  const title = decode(head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").trim();
  const first = title.split(/\s+[|\-–—·:]\s+/)[0]?.trim();
  const name = first || site || fallback.name;

  const iconTag =
    head.match(/<link[^>]+rel=["'](?:apple-touch-icon)["'][^>]*>/i)?.[0] ??
    head.match(/<link[^>]+rel=["'](?:shortcut )?icon["'][^>]*>/i)?.[0];
  const href = iconTag ? attr(iconTag, /.*/s, "href") : "";
  let icon = fallback.icon;
  if (href) {
    try {
      icon = new URL(decode(href), pageUrl).toString();
    } catch {
      // keep the fallback
    }
  }
  return { name: name.slice(0, 80), icon };
}

function fallbackPreview(url: string): Preview {
  const parsed = new URL(url);
  const host = parsed.hostname.replace(/^www\./, "");
  const label = host.split(".")[0] ?? host;
  return { name: label.charAt(0).toUpperCase() + label.slice(1), icon: `${parsed.origin}/favicon.ico` };
}

function attr(html: string, tag: RegExp, name: string): string {
  const match = html.match(tag)?.[0];
  if (!match) return "";
  return match.match(new RegExp(`${name}=["']([^"']*)["']`, "i"))?.[1] ?? "";
}

function decode(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)));
}

async function readCapped(body: ReadableStream<Uint8Array>, limit: number): Promise<string> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < limit) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
  }
  await reader.cancel().catch(() => undefined);
  return new TextDecoder().decode(Buffer.concat(chunks).subarray(0, limit));
}
