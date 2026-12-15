// A small RSS 2.0, RSS 1.0 and Atom reader: enough for headlines, links,
// dates and a summary. Feeds are untrusted text; nothing here runs or
// renders markup, and links are kept only when they are http or https.

// `categories` are the item's RSS <category> texts or Atom category terms.
export type Entry = { title: string; link: string | null; published: number | null; summary: string; source: string | null; id: string | null; categories: string[] };
export type Feed = { title: string | null; entries: Entry[] };

export function parseFeed(xml: string): Feed {
  const kind = /<rss\b/i.test(xml) ? "rss" : /<feed\b/i.test(xml) ? "atom" : /<rdf:RDF\b/i.test(xml) ? "rdf" : null;
  if (!kind) throw new Error("Not an RSS or Atom feed");
  const itemTag = kind === "atom" ? "entry" : "item";
  const blocks = [...xml.matchAll(new RegExp(`<${itemTag}\\b[^>]*>([\\s\\S]*?)</${itemTag}>`, "gi"))].map((m) => m[1]!);
  const firstItem = xml.search(new RegExp(`<${itemTag}\\b`, "i"));
  const head = firstItem < 0 ? xml : xml.slice(0, firstItem);
  const title = text(head, "title");

  const entries = blocks.map((block): Entry => {
    const link = kind === "atom" ? atomLink(block) : text(block, "link") || attr(block, "link", "href");
    return {
      title: text(block, "title") ?? "",
      link: safeUrl(link),
      published: date(text(block, "pubDate") ?? text(block, "published") ?? text(block, "dc:date") ?? text(block, "updated")),
      summary: firstSentence(plain(text(block, "description") ?? text(block, "summary") ?? text(block, "content") ?? "")),
      source: text(block, "source") || null,
      id: text(block, "guid") ?? text(block, "id"),
      categories: categories(block),
    };
  });
  return { title, entries: entries.filter((e) => e.title) };
}

// Every <category>: RSS keeps the name as its text, Atom in a term attribute.
function categories(xml: string): string[] {
  return [...xml.matchAll(/<category\b([^>]*?)(?:\/>|>([\s\S]*?)<\/category>)/gi)]
    .map((m) => {
      const term = /\bterm\s*=\s*("([^"]*)"|'([^']*)')/i.exec(m[1] ?? "");
      const value = term ? (term[2] ?? term[3] ?? "") : (m[2] ?? "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
      return decode(value).trim();
    })
    .filter(Boolean);
}

// The text of the first <tag>, with CDATA unwrapped and entities decoded.
function text(xml: string, tag: string): string | null {
  const name = tag.replace(":", "\\:");
  const match = new RegExp(`<${name}\\b[^>]*?(?:/>|>([\\s\\S]*?)</${name}>)`, "i").exec(xml);
  if (!match || match[1] === undefined) return null;
  return decode(match[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")).trim();
}

function attr(xml: string, tag: string, name: string): string | null {
  const match = new RegExp(`<${tag}\\b[^>]*\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(xml);
  return match ? decode(match[2] ?? match[3] ?? "") : null;
}

// Atom: the rel="alternate" link, or the first link with no rel.
function atomLink(xml: string): string | null {
  const links = [...xml.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]);
  const pick = links.find((l) => /\brel\s*=\s*["']alternate["']/i.test(l)) ?? links.find((l) => !/\brel\s*=/i.test(l));
  return pick ? attr(pick, "link", "href") : null;
}

function safeUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function date(value: string | null): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”" };

export function decode(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : whole;
    }
    return named[code.toLowerCase()] ?? whole;
  });
}

// Markup out, entities decoded, whitespace collapsed. A description is often
// escaped HTML, so this runs after the first decode.
function plain(value: string): string {
  return decode(value.replace(/<(script|style|figure|iframe)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

// The first sentence, at most about 200 characters.
export function firstSentence(value: string): string {
  const match = /^(.{20,}?[.!?])(\s|$)/.exec(value);
  const sentence = match ? match[1]! : value;
  return sentence.length > 200 ? `${sentence.slice(0, 197).replace(/\s+\S*$/, "")}…` : sentence;
}
