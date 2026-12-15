import type { Provider } from "../provider.ts";
import type { WidgetOf } from "../schemas.ts";
import { featured } from "./featured.ts";
import { parseFeed, type Entry } from "./feed.ts";
import type { NewsData, Story } from "./schema.ts";

type News = WidgetOf<"news">;
type FeedConfig = News["feeds"][number];

// Some sites refuse requests with no browser-like user agent.
const AGENT = "Mozilla/5.0 (compatible; Marquee wall dashboard)";
const MAX_STORIES = 40;
// How long a story that mentions a preferred place leads the others.
export const PREFER_MS = 12 * 3_600_000;

export const newsProvider: Provider<News> = {
  every: (widget) => widget.every * 60_000,
  fetch: (widget, signal) => gather(widget, signal),
  // Busy while a top or breaking story holds the top slot.
  activity: { level: (widget, data, now) => (featured(widget, data as NewsData, now) ? "active" : "quiet") },
  // On a still wall, a larger tile shows more headlines.
  spotlight: { has: (_widget, data) => (data as NewsData).stories.length > 0 },
};

export async function gather(widget: News, signal: AbortSignal, nowMs = Date.now()): Promise<NewsData> {
  const results = await Promise.allSettled(widget.feeds.map((feed) => read(feed, signal)));
  const failed: NewsData["failed"] = [];
  const found: Array<{ entry: Entry; feed: string; top: boolean; maxAge: number }> = [];
  results.forEach((result, i) => {
    const config = widget.feeds[i]!;
    if (result.status === "rejected") {
      failed.push({ name: config.name ?? new URL(config.url).hostname, error: (result.reason as Error).message });
      return;
    }
    const name = config.name ?? result.value.title ?? new URL(config.url).hostname;
    for (const entry of result.value.entries) {
      if (config.only && !matches(entry, config.only)) continue;
      if (config.skip && mentions(entry.title, config.skip)) continue;
      found.push({ entry: { ...entry, title: bare(entry.title, entry.source) }, feed: name, top: config.top, maxAge: config.max_age ?? widget.max_age });
    }
  });
  if (failed.length === widget.feeds.length) throw new Error(failed[0]!.error);

  // Newest first, within each feed's window; a story with no date can't be
  // placed in time, so it is dropped.
  const fresh = found
    .filter((f) => f.entry.published !== null && f.entry.published >= nowMs - f.maxAge * 3_600_000 && f.entry.published <= nowMs + 5 * 60_000)
    .sort((a, b) => b.entry.published! - a.entry.published!);

  // The same story from two feeds keeps the earliest copy and names the rest.
  const stories: Array<Story & { key: Set<string>; top: boolean }> = [];
  for (const f of fresh.slice().reverse()) {
    const words = wordsOf(f.entry.title);
    const link = f.entry.link ? canonical(f.entry.link) : null;
    const same = stories.find((s) => (link !== null && s.link !== null && canonical(s.link) === link) || similar(s.key, words));
    if (same) {
      if (same.source !== f.feed && !same.also.includes(f.feed)) same.also.push(f.feed);
      same.top ||= f.top;
      continue;
    }
    stories.push({
      title: f.entry.title,
      link: f.entry.link,
      source: f.entry.source ?? f.feed,
      also: [],
      published: new Date(f.entry.published!).toISOString(),
      summary: f.entry.summary,
      key: words,
      top: f.top,
    });
  }
  // Stories that mention a place in `prefer` lead while they are new, each
  // group newest first. Older, they take their place by date, so a slow
  // local feed's week of stories doesn't open every pass of the crawl.
  const ordered = stories.reverse();
  const preferred = (s: Story) =>
    widget.prefer.length > 0 && nowMs - Date.parse(s.published) < PREFER_MS && mentions(`${s.title} ${s.summary}`, widget.prefer);
  const newest = [...ordered.filter(preferred), ...ordered.filter((s) => !preferred(s))].slice(0, MAX_STORIES);
  return {
    stories: newest.map(({ key: _key, top: _top, ...story }) => story),
    failed,
    topCandidates: newest.flatMap((s, i) => (s.top ? [i] : [])),
  };
}

// Whether `text` contains one of `terms` as a word or phrase, ignoring case.
export function mentions(text: string, terms: readonly string[]): boolean {
  const lower = text.toLowerCase();
  return terms.some((term) => new RegExp(`(^|[^a-z0-9])${escape(term.trim().toLowerCase())}($|[^a-z0-9])`).test(lower));
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Google News ends each headline with " - Publisher"; the source already
// names it.
export function bare(title: string, source: string | null): string {
  return source && title.endsWith(` - ${source}`) ? title.slice(0, -(source.length + 3)) : title;
}

// Whether a story's address contains one of `only`, or one of its categories
// is one, ignoring case.
export function matches(entry: Entry, only: readonly string[]): boolean {
  const path = entry.link ? safePath(entry.link) : "";
  const kinds = entry.categories.map((c) => c.toLowerCase());
  return only.some((want) => {
    const term = want.trim().toLowerCase();
    return (path !== "" && path.includes(term)) || kinds.includes(term);
  });
}

function safePath(link: string): string {
  try {
    return new URL(link).pathname.toLowerCase();
  } catch {
    return "";
  }
}

async function read(feed: FeedConfig, signal: AbortSignal) {
  let response: Response;
  try {
    response = await fetch(feed.url, { signal, headers: { "user-agent": AGENT, accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5" } });
  } catch {
    throw new Error(signal.aborted ? "No answer in time" : "Can't reach the feed");
  }
  if (!response.ok) throw new Error(`Feed answered ${response.status}`);
  return parseFeed(await response.text());
}

// Lowercase words of three letters or more, for comparing headlines.
function wordsOf(title: string): Set<string> {
  return new Set(
    title
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 3),
  );
}

// Two headlines share most of their words: a story retold by another feed.
function similar(a: Set<string>, b: Set<string>): boolean {
  if (a.size < 3 || b.size < 3) return false;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared += 1;
  return shared / Math.min(a.size, b.size) >= 0.75;
}

// A link without its query or fragment, so tracking tags don't hide a match.
function canonical(link: string): string {
  const url = new URL(link);
  return `${url.host}${url.pathname}`.replace(/\/$/, "").toLowerCase();
}
