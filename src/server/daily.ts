import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { isMap, isScalar, parseDocument } from "yaml";
import type { Book, DailyInfo, DailySettings } from "../shared/daily.ts";
import type { EditResult } from "../widgets/bookmarks/edit.ts";
import { BookError, passageFor, readDailyBook, type DailyBook } from "./epub.ts";
import { replaceFile } from "./replace-file.ts";
import type { ConfigStore } from "./store.ts";

// The server's half of the daily page: the book, today's passage from it, and
// the last day someone read the page, which every screen shares.

export const MAX_BOOK = 64 * 1024 * 1024;

export class Daily {
  #store: ConfigStore;
  // Whether the config is your own. The tracked example is shared by everyone
  // with a checkout, so nothing is written beside it.
  #own: boolean;
  #book: { key: string; book: DailyBook | null; problem: string | null } | null = null;
  #seen: string | null = null;
  #loaded: Promise<void> | null = null;

  constructor(store: ConfigStore, own = true) {
    this.#store = store;
    this.#own = own;
  }

  async info(day: string): Promise<DailyInfo> {
    const [{ book, problem }, seen] = await Promise.all([this.#read(), this.seen()]);
    const passage = book ? passageFor(book, day) : null;
    const about: Book | null = book ? { title: book.title, author: book.author, count: book.passages.size } : null;
    return { day, seen: seen !== null && seen >= day, book: about, passage, problem: book && !passage ? "The book has no passage for today." : problem };
  }

  // The last day marked read, as YYYY-MM-DD.
  async seen(): Promise<string | null> {
    this.#loaded ??= readFile(this.#stateFile, "utf8")
      .then((text) => {
        const saved = (JSON.parse(text) as { seen?: unknown }).seen;
        if (typeof saved === "string") this.#seen = saved;
      })
      .catch(() => undefined);
    await this.#loaded;
    return this.#seen;
  }

  async markSeen(day: string): Promise<void> {
    if (((await this.seen()) ?? "") >= day) return;
    this.#seen = day;
    if (this.#own) await replaceFile(this.#stateFile, `${JSON.stringify({ seen: day })}\n`);
  }

  // Reads an uploaded book before keeping it, so a file that is no daily
  // reader never replaces one that is. It goes in books/ beside
  // dashboard.yaml, under its own title rather than a name the browser sent.
  async addBook(bytes: Buffer): Promise<{ ok: true; book: Book } | { ok: false; error: string }> {
    if (!this.#own) return { ok: false, error: "Marquee is showing the example dashboard. Copy config.example to config first" };
    let book: DailyBook;
    try {
      book = readDailyBook(bytes);
    } catch (error) {
      return { ok: false, error: problemOf(error) };
    }
    const name = `books/${slug(book.title)}.epub`;
    await mkdir(join(this.#store.dir, "books"), { recursive: true });
    await writeFile(join(this.#store.dir, name), bytes);
    const result = await this.#store.edit((text) => applyDailyEdit(text, { book: name }));
    return result.ok ? { ok: true, book: { title: book.title, author: book.author, count: book.passages.size } } : result;
  }

  get #stateFile(): string {
    return join(this.#store.dir, "daily.json");
  }

  // The configured book, read again only when the file changes.
  async #read(): Promise<{ book: DailyBook | null; problem: string | null }> {
    const name = this.#store.config?.daily?.book;
    if (!name) return { book: null, problem: null };
    const path = resolve(this.#store.dir, name);
    let key: string;
    try {
      const file = await stat(path);
      if (file.size > MAX_BOOK) return { book: null, problem: "The book is too big to read." };
      key = `${path}\n${file.mtimeMs}\n${file.size}`;
    } catch {
      return { book: null, problem: "The book is missing. Choose it again in Settings." };
    }
    if (this.#book?.key !== key) {
      try {
        this.#book = { key, book: readDailyBook(await readFile(path)), problem: null };
      } catch (error) {
        this.#book = { key, book: null, problem: `${problemOf(error)}.` };
      }
    }
    return this.#book;
  }
}

function problemOf(error: unknown): string {
  return error instanceof BookError ? error.message : "Marquee could not read that book";
}

function slug(title: string): string {
  const name = title
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return name || "daily-readings";
}

// Writes settings under `daily:`, leaving every other line as it was.
export function applyDailyEdit(text: string, change: DailySettings & { book?: string }): EditResult {
  const doc = parseDocument(text);
  if (doc.errors.length > 0) return { ok: false, error: "dashboard.yaml has a YAML error; fix it by hand first" };
  const daily: unknown = doc.get("daily", true);
  if (!isMap(daily)) {
    // `daily:` with every key commented out is null.
    if (daily !== undefined && !(isScalar(daily) && daily.value === null)) return { ok: false, error: "Edit daily in dashboard.yaml" };
    const map = doc.createNode({});
    if (isScalar(daily)) {
      map.commentBefore = daily.commentBefore;
      map.comment = daily.comment;
    }
    doc.set("daily", map);
  }
  for (const [key, value] of Object.entries(change)) {
    if (value === null) doc.deleteIn(["daily", key]);
    else if (value !== undefined) doc.setIn(["daily", key], value);
  }
  return { ok: true, text: doc.toString({ lineWidth: 0 }) };
}
