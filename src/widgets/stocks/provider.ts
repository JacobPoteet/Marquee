import type { Provider } from "../provider.ts";
import type { WidgetOf } from "../schemas.ts";
import type { Quote, StocksData } from "./schema.ts";
import { yahooQuote } from "./yahoo.ts";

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
  fetch: (widget, signal) => collect(widget, sources[widget.source], signal),
};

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
