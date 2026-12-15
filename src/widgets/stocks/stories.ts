import { parseFeed, type Entry } from "../news/feed.ts";

// A new Yahoo Finance story about the watchlist drops in above the quotes for
// a few minutes. It comes at most once every 45 minutes so it stays a
// surprise, and only for a story under half an hour old.
export type StockStory = { title: string; link: string | null; published: number; until: number };

const FEED = "https://feeds.finance.yahoo.com/rss/2.0/headline";
const AGENT = "Mozilla/5.0 (compatible; Marquee wall dashboard)";
export const SHOW_MS = 5 * 60_000;
export const GAP_MS = 45 * 60_000;
export const FRESH_MS = 30 * 60_000;
// Quotes refresh every 15 seconds; the feed is read at most this often.
export const READ_MS = 5 * 60_000;

export type ReadFeed = (url: string, signal: AbortSignal) => Promise<Entry[]>;

type Memory = { readAt: number; entries: Entry[]; shown: Set<string>; story: StockStory | null; lastAt: number };

// The story to show now, or null. It never throws: a feed that fails leaves
// the quotes alone and tries again at the next read.
export async function lead(symbols: string[], memory: Map<string, unknown>, now: number, signal: AbortSignal, read: ReadFeed = readFeed): Promise<StockStory | null> {
  let m = memory.get("stories") as Memory | undefined;
  if (!m) {
    m = { readAt: -Infinity, entries: [], shown: new Set(), story: null, lastAt: -Infinity };
    memory.set("stories", m);
  }
  if (now - m.readAt >= READ_MS) {
    m.readAt = now;
    const url = `${FEED}?s=${symbols.map(encodeURIComponent).join(",")}&region=US&lang=en-US`;
    m.entries = await read(url, signal).catch(() => m.entries);
  }
  if (m.story && now < m.story.until) return m.story;
  m.story = null;
  if (now - m.lastAt < GAP_MS) return null;
  const fresh = m.entries
    .filter((e) => e.published !== null && now - e.published <= FRESH_MS && now >= e.published && !m.shown.has(key(e)))
    .sort((a, b) => b.published! - a.published!);
  const pick = fresh[0];
  if (!pick) return null;
  m.shown.add(key(pick));
  m.lastAt = now;
  m.story = { title: pick.title, link: pick.link, published: pick.published!, until: now + SHOW_MS };
  return m.story;
}

const key = (e: Entry) => e.id ?? e.link ?? e.title;

async function readFeed(url: string, signal: AbortSignal): Promise<Entry[]> {
  const response = await fetch(url, { signal, headers: { "user-agent": AGENT } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return parseFeed(await response.text()).entries;
}
