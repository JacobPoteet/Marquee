import type { EntryBlock, EntryRun } from "../shared/journal.ts";
import { wordsIn } from "../shared/journal.ts";

// A Day One entry's words, for the reading window and for counting. Entries
// come two ways: the apps write rich text, a list of runs in which a line
// break ends a line, and older ones hold Markdown. Whatever else is in there
// (cards, embeds, colours) is left out, and never breaks the rest.

type Loose = Record<string, unknown>;
const isObject = (value: unknown): value is Loose => typeof value === "object" && value !== null && !Array.isArray(value);
const textOf = (value: unknown) => (typeof value === "string" ? value : "");

// Rich text wins when it holds anything, as it does in Day One's own apps.
export function blocksOf(entry: { body?: unknown; richTextJSON?: unknown }): EntryBlock[] {
  const nodes = nodesOf(entry.richTextJSON);
  return nodes.length > 0 ? fromRich(nodes) : fromMarkdown(textOf(entry.body));
}

// The words someone wrote, without the ones they quoted.
export const wordsWritten = (blocks: readonly EntryBlock[]): number => blocks.reduce((sum, { kind, runs }) => (kind === "quote" ? sum : sum + wordsIn(runs.map((run) => run.text).join(""))), 0);

function nodesOf(rich: unknown): Loose[] {
  let doc = rich;
  if (typeof doc === "string") {
    try {
      doc = JSON.parse(doc);
    } catch {
      return [];
    }
  }
  if (!isObject(doc)) return [];
  const nodes = doc.nodes ?? doc.contents;
  return Array.isArray(nodes) ? nodes.filter(isObject) : [];
}

// Gathers lines into blocks, and notes where an empty one stood between them.
class Page {
  blocks: EntryBlock[] = [];
  #gap = false;

  add(block: EntryBlock): void {
    if (block.kind !== "rule" && !block.runs.some((run) => run.text.trim())) {
      this.#gap = this.blocks.length > 0;
      return;
    }
    this.blocks.push(this.#gap ? { ...block, gap: true } : block);
    this.#gap = false;
  }
}

function fromRich(nodes: readonly Loose[]): EntryBlock[] {
  const page = new Page();
  let runs: EntryRun[] = [];
  let line: Loose | null = null;
  // What a numbered line without a number of its own comes after.
  let number = 0;
  const end = () => {
    const style = line ?? {};
    if (style.listStyle === "numbered") number = typeof style.listIndex === "number" ? style.listIndex : number + 1;
    else number = 0;
    page.add(lineOf(style, runs, number));
    runs = [];
    line = null;
  };
  for (const node of nodes) {
    if (typeof node.text === "string") {
      const attributes = isObject(node.attributes) ? node.attributes : {};
      node.text.split("\n").forEach((text, i) => {
        if (i > 0) end();
        // The first run of a line says what the line is.
        if (text && line === null) line = isObject(attributes.line) ? attributes.line : {};
        if (text) runs.push(runOf(text, attributes));
      });
      continue;
    }
    if (!Array.isArray(node.embeddedObjects)) continue;
    if (runs.length > 0) end();
    for (const object of node.embeddedObjects.filter(isObject)) {
      if (object.type === "horizontalLineRule" || object.type === "horizontalRuleLine") page.add({ kind: "rule", runs: [] });
      if (object.type === "table" && Array.isArray(object.rows)) for (const row of object.rows) if (Array.isArray(row)) page.add({ kind: "text", runs: cellsOf(row) });
    }
  }
  if (runs.length > 0) end();
  return page.blocks;
}

function lineOf(style: Loose, runs: EntryRun[], number: number): EntryBlock {
  if (typeof style.header === "number" && style.header > 0) return { kind: "heading", runs };
  if (style.codeBlock === true) return { kind: "code", runs };
  if (style.quote === true) return { kind: "quote", runs };
  if (style.listStyle === "numbered") return { kind: "item", mark: `${number}.`, runs };
  if (style.listStyle === "checkbox") return { kind: "item", mark: style.checked === true ? "☑" : "☐", runs };
  if (style.listStyle === "bulleted") return { kind: "item", mark: "•", runs };
  return { kind: "text", runs };
}

function runOf(text: string, attributes: Loose): EntryRun {
  return {
    text,
    ...(attributes.bold === true && { bold: true as const }),
    ...(attributes.italic === true && { italic: true as const }),
    ...(attributes.strikethrough === true && { strike: true as const }),
    ...(attributes.inlineCode === true && { code: true as const }),
  };
}

function cellsOf(row: readonly unknown[]): EntryRun[] {
  return row.filter(isObject).flatMap((cell, i) => {
    const content = Array.isArray(cell.content) ? cell.content.filter(isObject) : [];
    const runs = content.map((run) => runOf(textOf(run.text), isObject(run.attributes) ? run.attributes : {}));
    return i > 0 ? [{ text: "  ·  " }, ...runs] : runs;
  });
}

function fromMarkdown(body: string): EntryBlock[] {
  const page = new Page();
  let code = false;
  for (const raw of body.replace(/\r\n?/g, "\n").split("\n")) {
    if (/^\s*(```|~~~)/.test(raw)) {
      code = !code;
      continue;
    }
    if (code) {
      page.add({ kind: "code", runs: [{ text: raw }] });
      continue;
    }
    // A picture or a card is counted beside the entry, not shown in it.
    const line = raw.replace(/!\[[^\]]*\]\([^)]*\)/g, "").trim();
    const heading = /^#{1,6}\s+(.*?)\s*#*$/.exec(line);
    const quote = /^>\s?(.*)$/.exec(line);
    const item = /^(?:[-*+]|(\d+)[.)])\s+(?:\[([ xX])\]\s+)?(.*)$/.exec(line);
    if (/^([-*_])(\s*\1){2,}$/.test(line)) page.add({ kind: "rule", runs: [] });
    else if (heading) page.add({ kind: "heading", runs: runsOf(heading[1]!) });
    else if (quote) page.add({ kind: "quote", runs: runsOf(quote[1]!) });
    else if (item) page.add({ kind: "item", mark: item[2] ? (item[2] === " " ? "☐" : "☑") : item[1] ? `${item[1]}.` : "•", runs: runsOf(item[3]!) });
    else page.add({ kind: "text", runs: runsOf(line) });
  }
  return page.blocks;
}

const INLINE = /\\([!-/:-@[-`{-~])|`([^`]+)`|\*\*(.+?)\*\*|(?<![\p{L}\p{N}])__(.+?)__(?![\p{L}\p{N}])|~~(.+?)~~|\*(?!\s)(.+?)(?<!\s)\*|(?<![\p{L}\p{N}])_(?!\s)(.+?)(?<!\s)_(?![\p{L}\p{N}])|\[([^\]]+)\]\([^)]*\)|&nbsp;/gu;

function runsOf(text: string, style: Omit<EntryRun, "text"> = {}): EntryRun[] {
  const runs: EntryRun[] = [];
  const add = (words: string) => {
    const last = runs.at(-1);
    if (!words) return;
    if (last && last.bold === style.bold && last.italic === style.italic && last.strike === style.strike && !last.code) last.text += words;
    else runs.push({ text: words, ...style });
  };
  let at = 0;
  for (const match of text.matchAll(INLINE)) {
    add(text.slice(at, match.index));
    at = match.index + match[0].length;
    const [, escaped, code, stars, lines, strike, star, line, link] = match;
    if (escaped) add(escaped);
    else if (code) runs.push({ text: code, ...style, code: true });
    else if (stars ?? lines) runs.push(...runsOf((stars ?? lines)!, { ...style, bold: true }));
    else if (strike) runs.push(...runsOf(strike, { ...style, strike: true }));
    else if (star ?? line) runs.push(...runsOf((star ?? line)!, { ...style, italic: true }));
    else if (link) runs.push(...runsOf(link, style));
    else add(" ");
  }
  add(text.slice(at));
  return runs;
}
