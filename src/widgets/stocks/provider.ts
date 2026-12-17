import type { Provider } from "../provider.ts";
import type { WidgetOf } from "../schemas.ts";
import type { Quote, StocksData } from "./schema.ts";
import { hasStory, lead, showStoryNext } from "./stories.ts";
import { yahooQuote } from "./yahoo.ts";
import { fetchMovers } from "./movers.ts";
import type { Movers } from "./schema.ts";

type Stocks = WidgetOf<"stocks">;

// A source fetches one symbol. Yahoo is the only one today; another, such as
// Finnhub with a key, slots in here if Yahoo breaks.
export type Source = (symbol: string, label: string | undefined, signal: AbortSignal) => Promise<Quote>;
const sources: Record<Stocks["source"], Source> = {
  yahoo: (symbol, label, signal) => yahooQuote(symbol, label, signal),
};

const OPEN = 15_000;
const EXTENDED = 60_000;
const CLOSED = 15 * 60_000;
// Movers change slowly, and take a dozen calls, so they refresh this often
// while the market is open and every 15 minutes when it is not.
const MOVERS_OPEN = 5 * 60_000;

export const stocksProvider: Provider<Stocks> = {
  every: () => OPEN,
  // Fast while any market a symbol trades on is open, slower in pre-market
  // and after hours, and every 15 minutes when all are shut.
  next: (_widget, data) => {
    const quotes = (data as StocksData).quotes.filter((q): q is Quote => "price" in q);
    if (quotes.some((q) => q.session === "open")) return OPEN;
    if (quotes.some((q) => q.session === "pre" || q.session === "after" || q.session === "always")) return EXTENDED;
    return CLOSED;
  },
  async fetch(widget, signal, memory) {
    const [data, story] = await Promise.all([
      collect(widget, sources[widget.source], signal),
      wantsStory(widget) ? lead(widget.symbols.map((s) => s.symbol), memory, Date.now(), signal) : null,
    ]);
    if (widget.view !== "movers" && !offersMovers(widget)) return { ...data, story };
    return { ...data, story, movers: await movers(data, memory, signal) };
  },
  // Every few minutes the tile takes a turn in place: a waiting story above
  // the rows, or the movers instead of the rows. With both on offer they
  // alternate, so a busy news day never crowds the movers out.
  spotlight: {
    has: (widget, data, memory, now) => (wantsStory(widget) && hasStory(memory, now)) || (offersMovers(widget) && Boolean((data as StocksData).movers)),
    start: (widget, memory, now) => {
      const story = wantsStory(widget) && hasStory(memory, now);
      const movers = offersMovers(widget) && Boolean((memory.get("movers") as Kept | undefined)?.movers);
      const pick = story && (!movers || memory.get("turn") !== "story") ? "story" : "movers";
      memory.set("turn", pick);
      if (pick === "story") showStoryNext(memory);
    },
    inPlace: true,
  },
  // Every market a symbol trades on is shut, pre-market and after hours
  // included: a standby widget may have the tile. Crypto never shuts.
  idle: (_widget, data) => (data as StocksData).quotes.every((q) => !("price" in q) || q.session === "closed"),
  // Busy while a story shows. It ages out between fetches.
  activity: { level: (_widget, data, now) => ((data as StocksData).story && now < (data as StocksData).story!.until ? "active" : "quiet") },
};

const wantsStory = (widget: Stocks) => widget.headlines && widget.view === "rows" && widget.size !== "small";
const offersMovers = (widget: Stocks) => widget.movers && widget.view === "rows" && widget.size !== "small";

type Kept = { at: number; movers: Movers | null };

// A failed fetch waits this long before the next try.
const MOVERS_RETRY = 60_000;

// The movers, fetched again once they are older than their interval. When
// Yahoo fails, the last lists stay up, and Marquee asks again a minute later
// rather than at every quote.
async function movers(data: StocksData, memory: Map<string, unknown>, signal: AbortSignal): Promise<Movers | null> {
  const kept = memory.get("movers") as Kept | undefined;
  const wait = data.session === "open" ? MOVERS_OPEN : CLOSED;
  const now = Date.now();
  if (kept && now - kept.at < wait) return kept.movers;
  try {
    const fresh = await fetchMovers(signal, (symbol, s) => yahooQuote(symbol, undefined, s));
    memory.set("movers", { at: now, movers: fresh });
    return fresh;
  } catch {
    memory.set("movers", { at: now - wait + MOVERS_RETRY, movers: kept?.movers ?? null });
    return kept?.movers ?? null;
  }
}

export async function collect(widget: Stocks, source: Source, signal: AbortSignal): Promise<StocksData> {
  const results = await Promise.allSettled(widget.symbols.map((s) => source(s.symbol, s.label, signal)));
  const quotes = results.map((result, i) => {
    const { symbol, label } = widget.symbols[i]!;
    return result.status === "fulfilled" ? result.value : { symbol, label: label ?? symbol, error: (result.reason as Error).message };
  });
  // One symbol failing shows on its row; all failing is the tile's error.
  if (quotes.every((q) => "error" in q)) throw new Error((quotes[0] as { error: string }).error);
  const market = quotes.find((q): q is Quote => "session" in q && q.session !== "always");
  return { session: market ? (market.session as StocksData["session"]) : null, quotes };
}
