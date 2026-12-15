import type { Quote, Session } from "./schema.ts";

// Yahoo Finance's chart endpoint: no key, one symbol a call, with the day's
// points including pre-market and after hours. Yahoo refuses requests that
// do not look like a browser, so this sends a browser's user agent.
const BASE = "https://query1.finance.yahoo.com/v8/finance/chart/";
const AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

type Period = { start: number; end: number };
type Chart = {
  chart?: {
    result?: Array<{
      meta: {
        symbol: string;
        shortName?: string;
        longName?: string;
        instrumentType?: string;
        regularMarketPrice?: number;
        previousClose?: number;
        chartPreviousClose?: number;
        currentTradingPeriod?: { pre: Period; regular: Period; post: Period };
      };
      timestamp?: number[];
      indicators?: { quote?: Array<{ close?: Array<number | null> }> };
    }> | null;
    error?: { code?: string; description?: string } | null;
  };
};

// The most points a sparkline keeps; a day at 5 minutes is near 200.
const SPARK_POINTS = 60;

export async function yahooQuote(symbol: string, label: string | undefined, signal: AbortSignal, nowMs = Date.now(), base = BASE): Promise<Quote> {
  const url = `${base}${encodeURIComponent(symbol)}?range=1d&interval=5m&includePrePost=true`;
  let response: Response;
  try {
    response = await fetch(url, { signal, headers: { "user-agent": AGENT, accept: "application/json" } });
  } catch {
    throw new Error(signal.aborted ? "No answer in time" : "Can't reach Yahoo Finance");
  }
  if (response.status === 429) throw new Error("Yahoo is limiting requests");
  const body = (await response.json().catch(() => ({}))) as Chart;
  const result = body.chart?.result?.[0];
  if (!result) {
    const code = body.chart?.error?.code;
    throw new Error(code === "Not Found" || response.status === 404 ? "No such symbol" : `Yahoo answered ${response.status}`);
  }
  const { meta } = result;
  const previousClose = meta.previousClose ?? meta.chartPreviousClose;
  const price = meta.regularMarketPrice;
  if (price === undefined || previousClose === undefined) throw new Error("Yahoo sent no price");

  const times = result.timestamp ?? [];
  const closes = result.indicators?.quote?.[0]?.close ?? [];
  const points: Array<[number, number]> = [];
  times.forEach((t, i) => {
    const close = closes[i];
    if (typeof close === "number") points.push([t, close]);
  });

  const always = meta.instrumentType === "CRYPTOCURRENCY";
  const periods = meta.currentTradingPeriod;
  const session: Session | "always" = always ? "always" : periods ? sessionAt(periods, nowMs / 1000) : "closed";

  // A pre-market or after-hours trade: the latest point outside regular hours.
  let extended: Quote["extended"] = null;
  const last = points.at(-1);
  if (periods && (session === "pre" || session === "after") && last) {
    const outside = last[0] < periods.regular.start || last[0] >= periods.regular.end;
    if (outside && last[1] !== price) extended = { price: last[1], percent: ((last[1] - price) / price) * 100 };
  }

  return {
    symbol: meta.symbol,
    label: label ?? meta.symbol,
    name: meta.shortName ?? meta.longName ?? meta.symbol,
    price,
    change: price - previousClose,
    percent: ((price - previousClose) / previousClose) * 100,
    extended,
    spark: thin(points.map(([, close]) => close), SPARK_POINTS),
    previousClose,
    session,
  };
}

export function sessionAt(periods: { pre: Period; regular: Period; post: Period }, nowSeconds: number): Session {
  if (nowSeconds >= periods.regular.start && nowSeconds < periods.regular.end) return "open";
  if (nowSeconds >= periods.pre.start && nowSeconds < periods.pre.end) return "pre";
  if (nowSeconds >= periods.post.start && nowSeconds < periods.post.end) return "after";
  return "closed";
}

// Every nth point so a line keeps its shape in fewer points, always ending
// on the latest one.
export function thin(values: number[], most: number): number[] {
  if (values.length <= most) return values;
  const step = (values.length - 1) / (most - 1);
  return Array.from({ length: most }, (_, i) => values[Math.round(i * step)]!);
}
