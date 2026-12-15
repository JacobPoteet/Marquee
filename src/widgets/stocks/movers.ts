import type { Mover, Movers, Quote } from "./schema.ts";

// The market's movers from Yahoo Finance, for the movers view: what people
// are looking up (trending) and the day's biggest gainers and losers among
// US stocks. Neither needs a key. Trending names only its symbols, so their
// prices come from the chart endpoint the rows already use.

const BASE = "https://query1.finance.yahoo.com/";
const AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
// How many of each list the tile shows.
export const MOVERS = 5;

type Fetch = (url: string, signal: AbortSignal) => Promise<unknown>;
type QuoteOf = (symbol: string, signal: AbortSignal) => Promise<Quote>;

async function json(url: string, signal: AbortSignal): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, { signal, headers: { "user-agent": AGENT, accept: "application/json" } });
  } catch {
    throw new Error(signal.aborted ? "No answer in time" : "Can't reach Yahoo Finance");
  }
  if (response.status === 429) throw new Error("Yahoo is limiting requests");
  if (!response.ok) throw new Error(`Yahoo answered ${response.status}`);
  return response.json();
}

export async function fetchMovers(signal: AbortSignal, quoteOf: QuoteOf, get: Fetch = json, base = BASE): Promise<Movers> {
  const [trending, gainers, losers] = await Promise.all([
    trendingOf(get, base, signal, quoteOf),
    screen(get, base, "day_gainers", signal),
    screen(get, base, "day_losers", signal),
  ]);
  return { trending, gainers, losers };
}

// Trending symbols that are stocks or funds: an index (^DJI), a currency
// (EUR=X), a future (CL=F) or a coin (BTC-USD) is left out.
export function isStock(symbol: string): boolean {
  return !/^\^|=|-USD$/i.test(symbol);
}

async function trendingOf(get: Fetch, base: string, signal: AbortSignal, quoteOf: QuoteOf): Promise<Mover[]> {
  const body = (await get(`${base}v1/finance/trending/US?count=20`, signal)) as { finance?: { result?: Array<{ quotes?: Array<{ symbol?: unknown }> }> } };
  const symbols = (body.finance?.result?.[0]?.quotes ?? [])
    .map((q) => q.symbol)
    .filter((s): s is string => typeof s === "string" && isStock(s))
    .slice(0, MOVERS);
  const quotes = await Promise.allSettled(symbols.map((symbol) => quoteOf(symbol, signal)));
  return quotes.flatMap((q) => (q.status === "fulfilled" ? [{ symbol: q.value.symbol, name: q.value.name, price: q.value.price, percent: q.value.percent }] : []));
}

type Screened = { symbol?: unknown; shortName?: unknown; longName?: unknown; regularMarketPrice?: unknown; regularMarketChangePercent?: unknown };

async function screen(get: Fetch, base: string, id: "day_gainers" | "day_losers", signal: AbortSignal): Promise<Mover[]> {
  const body = (await get(`${base}v1/finance/screener/predefined/saved?scrIds=${id}&count=${MOVERS}&formatted=false`, signal)) as {
    finance?: { result?: Array<{ quotes?: Screened[] }> };
  };
  return (body.finance?.result?.[0]?.quotes ?? []).flatMap((q) => {
    if (typeof q.symbol !== "string" || typeof q.regularMarketPrice !== "number" || typeof q.regularMarketChangePercent !== "number") return [];
    const name = typeof q.shortName === "string" ? q.shortName : typeof q.longName === "string" ? q.longName : q.symbol;
    return [{ symbol: q.symbol, name, price: q.regularMarketPrice, percent: q.regularMarketChangePercent }];
  }).slice(0, MOVERS);
}
