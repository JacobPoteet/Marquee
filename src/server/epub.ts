import { inflateRawSync } from "node:zlib";
import type { Passage, Run } from "../shared/daily.ts";

// Reads a book of daily readings from an EPUB: its title, its author and one
// passage for each date. An EPUB is a zip of XHTML files, so this holds a
// small zip reader, a tolerant pass over the markup, and the rule for what a
// dated entry looks like. Nothing in a book is trusted: sizes are capped, and
// only plain text and italics come out.

export type DailyBook = { title: string; author: string | null; passages: Map<string, Passage> };

const MAX_ENTRIES = 10_000;
const MAX_FILE = 8 * 1024 * 1024;
const MAX_TEXT = 96 * 1024 * 1024;

export class BookError extends Error {}

const NOT_EPUB = "That file is not an EPUB";

export function readDailyBook(bytes: Buffer): DailyBook {
  const files = unzip(bytes);
  const container = files.text("META-INF/container.xml");
  const packagePath = container && attribute(/<(?:\w+:)?rootfile\b[^>]*>/i.exec(container)?.[0], "full-path");
  const opf = packagePath ? files.text(packagePath) : null;
  if (!packagePath || !opf) throw new BookError(NOT_EPUB);

  const passages = new Map<string, Passage>();
  for (const path of readingOrder(opf, packagePath)) {
    const page = files.text(path);
    if (!page) continue;
    for (const [date, passage] of entriesOf(blocksOf(page))) {
      // A contents page lists every date with nothing under it, and an index
      // may repeat one, so the fullest entry for a date is the real one.
      const known = passages.get(date);
      if (!known || size(passage) > size(known)) passages.set(date, passage);
    }
  }
  if (passages.size === 0) {
    if (files.has("META-INF/rights.xml") || files.has("META-INF/sinf.xml") || files.has("META-INF/encryption.xml")) throw new BookError("This book is locked by the shop it came from, so Marquee cannot read it");
    throw new BookError("No dated passages in that book. Marquee looks for an entry under each date, such as January 1");
  }
  return { title: metadata(opf, "title") ?? "Daily readings", author: metadata(opf, "creator"), passages };
}

// The passage for a YYYY-MM-DD day. A book with no February 29 reads the 28th.
export function passageFor(book: DailyBook, day: string): Passage | null {
  const date = day.slice(5);
  return book.passages.get(date) ?? (date === "02-29" ? (book.passages.get("02-28") ?? null) : null);
}

const size = (passage: Passage) => passage.body.reduce((sum, block) => sum + plain(block.runs).length, 0);

/* The zip. */

type Files = { has: (path: string) => boolean; text: (path: string) => string | null };

function unzip(bytes: Buffer): Files {
  // The end record sits last, before a comment of up to 64 KB.
  let end = -1;
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 0xffff); at--) {
    if (bytes.readUInt32LE(at) === 0x06054b50) {
      end = at;
      break;
    }
  }
  if (end < 0) throw new BookError(NOT_EPUB);
  const total = bytes.readUInt16LE(end + 10);
  let at = bytes.readUInt32LE(end + 16);
  if (total > MAX_ENTRIES) throw new BookError("That book has too many files in it");

  const entries = new Map<string, { method: number; packed: number; full: number; offset: number }>();
  for (let i = 0; i < total; i++) {
    if (at + 46 > bytes.length || bytes.readUInt32LE(at) !== 0x02014b50) throw new BookError(NOT_EPUB);
    const name = bytes.readUInt16LE(at + 28);
    entries.set(bytes.toString("utf8", at + 46, at + 46 + name), {
      method: bytes.readUInt16LE(at + 10),
      packed: bytes.readUInt32LE(at + 20),
      full: bytes.readUInt32LE(at + 24),
      offset: bytes.readUInt32LE(at + 42),
    });
    at += 46 + name + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
  }

  let read = 0;
  return {
    has: (path) => entries.has(path),
    text(path) {
      const entry = entries.get(path);
      if (!entry || entry.full > MAX_FILE) return null;
      const { offset } = entry;
      if (offset + 30 > bytes.length || bytes.readUInt32LE(offset) !== 0x04034b50) return null;
      const from = offset + 30 + bytes.readUInt16LE(offset + 26) + bytes.readUInt16LE(offset + 28);
      const packed = bytes.subarray(from, from + entry.packed);
      let body: Buffer;
      try {
        body = entry.method === 0 ? packed : entry.method === 8 ? inflateRawSync(packed, { maxOutputLength: MAX_FILE }) : Buffer.alloc(0);
      } catch {
        return null;
      }
      read += body.length;
      if (read > MAX_TEXT) throw new BookError("That book is too big to read");
      return body.toString("utf8").replace(/^\uFEFF/, "");
    },
  };
}

/* The package: metadata and the files in reading order. */

function attribute(tag: string | undefined, name: string): string | null {
  const found = tag && new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag);
  return found ? decode(found[1] ?? found[2] ?? "") : null;
}

function metadata(opf: string, name: string): string | null {
  const found = new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>([^<]*)<`, "i").exec(opf)?.[1];
  return (found && decode(found).replace(/\s+/g, " ").trim().slice(0, 200)) || null;
}

function readingOrder(opf: string, packagePath: string): string[] {
  const folder = packagePath.includes("/") ? packagePath.slice(0, packagePath.lastIndexOf("/") + 1) : "";
  const items = new Map<string, string>();
  for (const [tag] of opf.matchAll(/<(?:\w+:)?item\b[^>]*>/gi)) {
    const id = attribute(tag, "id");
    const href = attribute(tag, "href");
    if (id && href && /html/i.test(`${attribute(tag, "media-type")} ${href}`)) items.set(id, join(folder, href));
  }
  return [...opf.matchAll(/<(?:\w+:)?itemref\b[^>]*>/gi)].flatMap(([tag]) => items.get(attribute(tag, "idref") ?? "") ?? []);
}

function join(folder: string, href: string): string {
  let path = href.split("#")[0]!;
  try {
    path = decodeURIComponent(path);
  } catch {
    // Not percent-encoded after all.
  }
  const out: string[] = [];
  for (const part of `${folder}${path}`.split("/")) {
    if (part === "..") out.pop();
    else if (part !== "." && part !== "") out.push(part);
  }
  return out.join("/");
}

/* The markup, flattened to blocks of text. */

type Flat = { tag: string; heading: boolean; quote: boolean; classes: string; runs: Run[] };

const BLOCKS = new Set(["p", "div", "li", "blockquote", "h1", "h2", "h3", "h4", "h5", "h6", "section", "article", "body", "ul", "ol", "table", "tr", "td", "th", "aside", "header", "footer", "nav", "figure", "figcaption", "pre", "dd", "dt", "dl", "hr"]);
const VOID = new Set(["br", "hr", "img", "meta", "link", "input", "col", "wbr"]);
const ITALIC = new Set(["i", "em", "cite", "var", "dfn"]);
const DROP = "head|script|style|svg|title|math|template";

export function blocksOf(html: string): Flat[] {
  const clean = html
    .replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[|\]\]>|<!DOCTYPE[^>]*>/gi, "")
    .replace(new RegExp(`<(${DROP})\\b(?:[^>]*[^/])?>[\\s\\S]*?</\\1\\s*>`, "gi"), "");
  const blocks: Flat[] = [];
  const open: { tag: string; classes: string }[] = [];
  let runs: Run[] = [];

  const flush = () => {
    const kept = tidy(runs);
    runs = [];
    if (kept.length === 0) return;
    const block = open.findLast((each) => BLOCKS.has(each.tag));
    blocks.push({
      tag: block?.tag ?? "p",
      heading: open.some((each) => /^h[1-6]$/.test(each.tag)),
      quote: open.some((each) => each.tag === "blockquote"),
      classes: open.map((each) => each.classes).join(" ").toLowerCase(),
      runs: kept,
    });
  };

  for (const [token, close, name, rest] of clean.matchAll(/<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|[^<]+|</g)) {
    if (name === undefined) {
      const text = decode(token).replace(/\s+/g, " ");
      const italic = open.some((each) => ITALIC.has(each.tag) || /\bitalics?\b/i.test(each.classes));
      // A note's mark is no use without the notes.
      if (!open.some((each) => each.tag === "sup")) runs.push(italic ? { text, italic } : { text });
      continue;
    }
    const tag = name.toLowerCase().replace(/^\w+:/, "");
    if (tag === "br" && !close) runs.push({ text: "\n" });
    if (BLOCKS.has(tag)) flush();
    if (VOID.has(tag)) continue;
    if (close) {
      const at = open.findLastIndex((each) => each.tag === tag);
      if (at >= 0) open.length = at;
    } else if (!rest?.trimEnd().endsWith("/")) {
      open.push({ tag, classes: attribute(token, "class") ?? "" });
    }
  }
  flush();
  return blocks;
}

// Joins neighbouring runs of one style, and trims the spaces at the ends and
// around line breaks.
function tidy(runs: readonly Run[]): Run[] {
  const out: Run[] = [];
  for (const run of runs) {
    const last = out.at(-1);
    if (last && last.italic === run.italic) last.text += run.text;
    else if (run.text) out.push({ ...run });
  }
  let before = "";
  for (const run of out) {
    run.text = run.text.replace(/[^\S\n]+/g, " ").replace(/ ?\n ?/g, "\n");
    if (before === "" || /\s$/.test(before)) run.text = run.text.replace(/^\s+/, "");
    before = run.text || before;
  }
  while (out.length > 0) {
    out.at(-1)!.text = out.at(-1)!.text.trimEnd();
    if (out.at(-1)!.text) break;
    out.pop();
  }
  return out.filter((run) => run.text);
}

const plain = (runs: readonly Run[]) => runs.map((run) => run.text).join("");

/* The dated entries. */

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTH = `(${MONTHS.join("|")}|${MONTHS.map((m) => m.slice(0, 3)).join("|")}|sept)\\.?`;
const WEEKDAY = "(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day,?\\s+)?";
const DATED = [new RegExp(`^${WEEKDAY}${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, "i"), new RegExp(`^${WEEKDAY}(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}(?![a-z])`, "i")];

// The MM-DD a block opens an entry for, with whatever title follows the date
// on the same line. Running text that happens to start with a date has more
// after it than a title would, or no break before it, so it is left alone.
export function dateIn(block: Pick<Flat, "heading"> & { text: string }): { date: string; title: string } | null {
  const text = block.text.replace(/\s+/g, " ").trim();
  for (const [form, pattern] of DATED.entries()) {
    const found = pattern.exec(text);
    if (!found) continue;
    const month = MONTHS.findIndex((m) => m.startsWith((form === 0 ? found[1]! : found[2]!).toLowerCase().slice(0, 3))) + 1;
    const day = Number(form === 0 ? found[2] : found[1]);
    if (day < 1 || day > new Date(2024, month, 0).getDate()) return null;
    const rest = text.slice(found[0].length);
    const title = rest.replace(/^\s*[-–—:.,|]+\s*|^\s+/, "").trim();
    if (rest && (!block.heading || title.length > 120)) return null;
    return { date: `${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`, title };
  }
  return null;
}

function entriesOf(blocks: readonly Flat[]): [string, Passage][] {
  const starts = blocks.flatMap((block, at) => {
    const dated = dateIn({ heading: block.heading, text: plain(block.runs) });
    return dated ? [{ at, ...dated }] : [];
  });
  return starts.flatMap(({ at, date, title }, i): [string, Passage][] => {
    const passage = passageOf(blocks.slice(at + 1, starts[i + 1]?.at), title);
    return passage.body.length > 0 ? [[date, passage]] : [];
  });
}

const ATTRIBUTION = /^[—–―-]\s*\S/;

function passageOf(blocks: readonly Flat[], title: string): Passage {
  const rest = [...blocks];
  const passage: Passage = { title, epigraph: [], source: [], body: [] };
  // The title: the headings after the date, or a short line set apart from
  // the text under it.
  while (rest[0]?.heading) {
    const next = plain(rest.shift()!.runs).replace(/\s+/g, " ");
    passage.title = passage.title ? `${passage.title} ${next}` : next;
  }
  if (!passage.title && rest.length > 1) {
    const first = rest[0]!;
    const text = plain(first.runs);
    if (/title|heading|subhead/.test(first.classes) || (!first.quote && text.length <= 80 && !/[.,;:]$/.test(text))) {
      passage.title = text.replace(/\s+/g, " ");
      rest.shift();
    }
  }
  // The epigraph: quoted lines before the text, the last of them its source.
  const quoted = (block: Flat) => block.quote || /epigraph/.test(block.classes);
  while (rest.length > 1 && quoted(rest[0]!)) {
    const block = rest.shift()!;
    if (ATTRIBUTION.test(plain(block.runs)) || /source|attribut|credit/.test(block.classes)) {
      passage.source = trimDash(block.runs);
      break;
    }
    passage.epigraph.push(block.runs);
  }
  for (const block of rest) {
    // A divider month's page, or the next part of the book.
    if (block.heading) break;
    passage.body.push({ kind: block.tag === "li" ? "item" : block.quote ? "quote" : "text", runs: block.runs });
  }
  return passage;
}

const trimDash = (runs: readonly Run[]): Run[] => tidy(runs.map((run, i) => (i === 0 ? { ...run, text: run.text.replace(/^[—–―-]\s*/, "") } : run)));

/* Entities. */

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", mdash: "—", ndash: "–", hellip: "…", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”",
  eacute: "é", egrave: "è", agrave: "à", aacute: "á", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ", ccedil: "ç", uuml: "ü", ouml: "ö", auml: "ä", aelig: "æ", copy: "©", shy: "", ensp: " ", emsp: " ", thinsp: " ",
};

function decode(text: string): string {
  return text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w{2,8}));/gi, (whole, decimal?: string, hex?: string, name?: string) => {
    if (name) return NAMED[name] ?? NAMED[name.toLowerCase()] ?? whole;
    const code = decimal ? Number(decimal) : parseInt(hex!, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
}
