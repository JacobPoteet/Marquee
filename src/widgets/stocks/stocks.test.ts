import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseConfig } from "../../server/config.ts";
import type { WidgetOf } from "../schemas.ts";
import { collect, stocksProvider, type Source } from "./provider.ts";
import type { Quote, StocksData } from "./schema.ts";
import { sessionAt, thin, yahooQuote } from "./yahoo.ts";

// One trading day in New York: pre 4:00, regular 9:30 to 16:00, post to 20:00.
const day = Date.UTC(2026, 11, 14) / 1000;
const periods = {
  pre: { start: day + 9 * 3600, end: day + 14.5 * 3600 },
  regular: { start: day + 14.5 * 3600, end: day + 21 * 3600 },
  post: { start: day + 21 * 3600, end: day + 25 * 3600 },
};
const at = (hoursUtc: number) => (day + hoursUtc * 3600) * 1000;

let server: Server;
let base = "";
let agent = "";

beforeAll(async () => {
  server = createServer((request, response) => {
    agent = request.headers["user-agent"] ?? "";
    const symbol = decodeURIComponent(new URL(request.url!, "http://x").pathname.split("/").pop()!);
    const json = (status: number, body: unknown) => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (symbol === "LIMIT") return response.writeHead(429).end("Too Many Requests");
    if (symbol === "NOPE") return json(404, { chart: { result: null, error: { code: "Not Found", description: "No data found, symbol may be delisted" } } });
    // Points every 5 minutes from 4:00 to 20:30 UTC, with one gap.
    const times = Array.from({ length: 200 }, (_, i) => periods.pre.start + i * 300);
    const closes = times.map((_, i) => (i === 10 ? null : 100 + i * 0.05));
    json(200, {
      chart: {
        result: [
          {
            meta: {
              symbol,
              shortName: symbol === "BTC-USD" ? "Bitcoin USD" : "Apple Inc.",
              instrumentType: symbol === "BTC-USD" ? "CRYPTOCURRENCY" : "EQUITY",
              regularMarketPrice: 105,
              previousClose: 100,
              currentTradingPeriod: periods,
            },
            timestamp: times,
            indicators: { quote: [{ close: closes }] },
          },
        ],
        error: null,
      },
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/v8/finance/chart/`;
});

afterAll(() => {
  server.close();
});

const signal = () => new AbortController().signal;

describe("yahooQuote", () => {
  it("reads price, change from the previous close, a thinned sparkline and the session, as a browser", async () => {
    const quote = await yahooQuote("AAPL", undefined, signal(), at(18), base);
    expect(quote).toMatchObject({ symbol: "AAPL", label: "AAPL", name: "Apple Inc.", price: 105, change: 5, previousClose: 100, session: "open", extended: null });
    expect(quote.percent).toBeCloseTo(5);
    expect(quote.spark).toHaveLength(60);
    expect(quote.spark.at(-1)).toBeCloseTo(100 + 199 * 0.05);
    expect(agent).toMatch(/^Mozilla\//);
  });

  it("reports an after-hours trade beside the regular close", async () => {
    const quote = await yahooQuote("AAPL", "Apple", signal(), at(22), base);
    expect(quote.session).toBe("after");
    expect(quote.label).toBe("Apple");
    expect(quote.extended!.price).toBeCloseTo(109.95);
    expect(quote.extended!.percent).toBeCloseTo((4.95 / 105) * 100);
  });

  it("treats crypto as always trading", async () => {
    expect((await yahooQuote("BTC-USD", undefined, signal(), at(3), base)).session).toBe("always");
  });

  it("names an unknown symbol and a rate limit", async () => {
    await expect(yahooQuote("NOPE", undefined, signal(), at(18), base)).rejects.toThrow("No such symbol");
    await expect(yahooQuote("LIMIT", undefined, signal(), at(18), base)).rejects.toThrow("Yahoo is limiting requests");
  });
});

describe("sessions", () => {
  it("knows pre-market, open, after hours and closed", () => {
    expect([at(10), at(15), at(22), at(26), at(5)].map((t) => sessionAt(periods, t / 1000))).toEqual(["pre", "open", "after", "closed", "closed"]);
  });

  it("thins a line to the most points it may keep, ending on the latest", () => {
    expect(thin([1, 2, 3], 5)).toEqual([1, 2, 3]);
    expect(thin([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 3)).toEqual([0, 5, 10]);
  });
});

function widget(fields = "") {
  const result = parseConfig(`pages: [{ name: Home, widgets: [{ type: stocks, symbols: [AAPL, { symbol: "^GSPC", label: "S&P 500" }, NOPE]${fields} }] }]`, {});
  if (!result.ok) throw new Error(result.errors.join("; "));
  return result.config.pages[0]!.widgets[0] as WidgetOf<"stocks">;
}

const quote = (symbol: string, session: Quote["session"]): Quote => ({ symbol, label: symbol, name: symbol, price: 1, change: 0, percent: 0, extended: null, spark: [], previousClose: 1, session });

describe("stocks provider", () => {
  it("shows a failed symbol on its own row, and fails the tile only when all do", async () => {
    const source: Source = async (symbol, label) => {
      if (symbol === "NOPE") throw new Error("No such symbol");
      return { ...quote(symbol, "open"), label: label ?? symbol };
    };
    const data = await collect(widget(), source, signal());
    expect(data.session).toBe("open");
    expect(data.quotes.map((q) => q.label)).toEqual(["AAPL", "S&P 500", "NOPE"]);
    expect(data.quotes[2]).toEqual({ symbol: "NOPE", label: "NOPE", error: "No such symbol" });
    await expect(collect(widget(), async () => Promise.reject(new Error("Yahoo is limiting requests")), signal())).rejects.toThrow("Yahoo is limiting requests");
  });

  it("refreshes every 15 s while open, every minute around it, every 15 min when shut", () => {
    const next = (...sessions: Quote["session"][]) => stocksProvider.next!(widget(), { session: null, quotes: sessions.map((s, i) => quote(`S${i}`, s)) } satisfies StocksData);
    expect(next("closed", "open")).toBe(15_000);
    expect(next("after", "closed")).toBe(60_000);
    expect(next("closed", "always")).toBe(60_000);
    expect(next("closed")).toBe(15 * 60_000);
  });

  it("needs at least one symbol", () => {
    expect(parseConfig(`pages: [{ name: Home, widgets: [{ type: stocks, symbols: [] }] }]`, {}).ok).toBe(false);
  });
});

describe("example", () => {
  it("parses the commented stocks block in config.example once uncommented", async () => {
    const { exampleWithWidget } = await import("../example.ts");
    const result = parseConfig(exampleWithWidget("stocks"), {});
    expect(result.ok && result.config.pages[0]!.widgets.some((w) => w.type === "stocks")).toBe(true);
  });
});
