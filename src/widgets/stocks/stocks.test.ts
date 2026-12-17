import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseConfig } from "../../server/config.ts";
import type { WidgetOf } from "../schemas.ts";
import { collect, stocksProvider, type Source } from "./provider.ts";
import type { Quote, StocksData } from "./schema.ts";
import { FRESH_MS, GAP_MS, hasStory, lead, READ_MS, SHOW_MS, showStoryNext, type ReadFeed } from "./stories.ts";
import { sessionAt, thin, yahooQuote } from "./yahoo.ts";
import { fetchMovers, isStock } from "./movers.ts";
import { company } from "./View.tsx";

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

describe("stories", () => {
  const signal = new AbortController().signal;
  const entry = (title: string, published: number) => ({ title, link: `https://example.com/${title}`, published, summary: "", source: null, id: title, categories: [] });

  it("shows a fresh story for a few minutes, then waits 45 minutes before the next", async () => {
    const t0 = Date.UTC(2026, 11, 15, 15);
    let entries = [entry("old", t0 - FRESH_MS - 60_000), entry("new", t0 - 5 * 60_000)];
    let reads = 0;
    const read: ReadFeed = async () => {
      reads++;
      return entries;
    };
    const memory = new Map<string, unknown>();
    const first = await lead(["NVDA"], memory, t0, signal, read);
    expect(first?.title).toBe("new");
    expect(first?.until).toBe(t0 + SHOW_MS);
    // It holds while it shows, without reading the feed every 15 seconds.
    expect((await lead(["NVDA"], memory, t0 + 15_000, signal, read))?.title).toBe("new");
    expect(reads).toBe(1);

    // Gone after it shows, and a newer story waits out the gap.
    entries = [entry("newer", t0 + 20 * 60_000), ...entries];
    expect(await lead(["NVDA"], memory, t0 + SHOW_MS, signal, read)).toBeNull();
    expect(await lead(["NVDA"], memory, t0 + 25 * 60_000, signal, read)).toBeNull();
    expect(reads).toBeGreaterThan(1);
    expect((await lead(["NVDA"], memory, t0 + GAP_MS, signal, read))?.title).toBe("newer");
  });

  it("never shows a story twice or one over half an hour old, and shrugs off a failing feed", async () => {
    const t0 = Date.UTC(2026, 11, 15, 15);
    const memory = new Map<string, unknown>();
    const stale: ReadFeed = async () => [entry("stale", t0 - FRESH_MS - 1)];
    expect(await lead(["VTI"], memory, t0, signal, stale)).toBeNull();
    const broken: ReadFeed = async () => {
      throw new Error("HTTP 500");
    };
    expect(await lead(["VTI"], memory, t0 + READ_MS, signal, broken)).toBeNull();

    const once = new Map<string, unknown>();
    const same: ReadFeed = async () => [entry("same", t0)];
    expect((await lead(["VTI"], once, t0, signal, same))?.title).toBe("same");
    expect(await lead(["VTI"], once, t0 + GAP_MS, signal, same)).toBeNull();
  });

  it("lets a spotlight show the waiting story before the 45 minutes are up", async () => {
    const t0 = Date.UTC(2026, 11, 15, 15);
    const memory = new Map<string, unknown>();
    let entries = [entry("first", t0)];
    const read: ReadFeed = async () => entries;
    await lead(["NVDA"], memory, t0, signal, read);
    entries = [entry("second", t0 + 10 * 60_000), ...entries];
    const later = t0 + 10 * 60_000 + READ_MS;
    expect(hasStory(memory, t0 + SHOW_MS - 1)).toBe(false);
    expect(await lead(["NVDA"], memory, later, signal, read)).toBeNull();
    expect(hasStory(memory, later)).toBe(true);
    showStoryNext(memory);
    expect((await lead(["NVDA"], memory, later + 1, signal, read))?.title).toBe("second");
    expect(hasStory(memory, later + 2)).toBe(false);
  });

  it("makes the tile busy while a story shows", () => {
    const level = stocksProvider.activity!.level;
    const data = { session: null, quotes: [], story: { title: "x", link: null, published: 0, until: 1000 } } as StocksData;
    expect(level({} as WidgetOf<"stocks">, data, 999)).toBe("active");
    expect(level({} as WidgetOf<"stocks">, data, 1000)).toBe("quiet");
    expect(level({} as WidgetOf<"stocks">, { ...data, story: null }, 0)).toBe("quiet");
  });
});

describe("movers", () => {
  const screened = (rows: Array<[string, number]>) => ({
    finance: { result: [{ quotes: rows.map(([symbol, percent]) => ({ symbol, shortName: `${symbol} Inc.`, regularMarketPrice: 10, regularMarketChangePercent: percent })) }] },
  });
  const get = async (url: string) => {
    if (url.includes("trending")) return { finance: { result: [{ quotes: ["^DJI", "NVDA", "BTC-USD", "EURUSD=X", "NET", "BAD"].map((symbol) => ({ symbol })) }] } };
    if (url.includes("day_gainers")) return screened([["RLAY", 15.6], ["MANE", 13.8]]);
    return screened([["SLS", -19.5], ["ACI", -11.1]]);
  };
  const quoteOf = async (symbol: string) => {
    if (symbol === "BAD") throw new Error("No such symbol");
    return { symbol, name: `${symbol} Corp`, price: 100, percent: 2 } as Quote;
  };

  it("lists trending stocks, leaving out indexes, coins, currencies and symbols with no quote, and the day's gainers and losers", async () => {
    const movers = await fetchMovers(AbortSignal.timeout(1000), quoteOf, get);
    expect(movers.trending.map((m) => m.symbol)).toEqual(["NVDA", "NET"]);
    expect(movers.gainers).toEqual([
      { symbol: "RLAY", name: "RLAY Inc.", price: 10, percent: 15.6 },
      { symbol: "MANE", name: "MANE Inc.", price: 10, percent: 13.8 },
    ]);
    expect(movers.losers.map((m) => m.percent)).toEqual([-19.5, -11.1]);
    expect(isStock("^GSPC") || isStock("CL=F") || isStock("ETH-USD")).toBe(false);
    expect(isStock("BRK-B")).toBe(true);
  });

  it("takes view: movers in the config", () => {
    const result = parseConfig(`pages: [{ name: Home, widgets: [{ type: stocks, view: movers, symbols: [VTI] }] }]`, {});
    expect(result.ok).toBe(true);
  });
});

describe("movers on the rows view", () => {
  it("offers the movers to the director only when asked, on a tile bigger than small, once it has them", () => {
    const widget = (extra: string) => {
      const result = parseConfig(`pages: [{ name: Home, widgets: [{ type: stocks, headlines: false, symbols: [VTI]${extra} }] }]`, {});
      if (!result.ok) throw new Error("bad config");
      return result.config.pages[0]!.widgets[0] as WidgetOf<"stocks">;
    };
    const has = stocksProvider.spotlight!.has;
    const data = (movers: StocksData["movers"]): StocksData => ({ session: "open", quotes: [], movers });
    const lists = { trending: [], gainers: [], losers: [] };
    expect(has(widget(", movers: true"), data(lists), new Map(), 0)).toBe(true);
    expect(has(widget(", movers: true"), data(null), new Map(), 0)).toBe(false);
    expect(has(widget(""), data(lists), new Map(), 0)).toBe(false);
    expect(has(widget(", movers: true, size: small"), data(lists), new Map(), 0)).toBe(false);
  });
});

describe("turns", () => {
  it("alternates a waiting story with the movers, so stories never crowd the movers out", async () => {
    const widget = (() => {
      const result = parseConfig(`pages: [{ name: Home, widgets: [{ type: stocks, movers: true, symbols: [VTI] }] }]`, {});
      if (!result.ok) throw new Error("bad config");
      return result.config.pages[0]!.widgets[0] as WidgetOf<"stocks">;
    })();
    const t0 = Date.UTC(2026, 11, 15, 15);
    const memory = new Map<string, unknown>();
    const lists = { trending: [], gainers: [], losers: [] };
    memory.set("movers", { at: t0, movers: lists });
    const entry = (title: string, published: number) => ({ title, link: null, published, summary: "", source: null, id: title, categories: [] });
    const read: ReadFeed = async () => [entry("one", t0 - 60_000), entry("two", t0 - 120_000)];
    await lead(["VTI"], memory, t0, new AbortController().signal, read);
    const turn = () => {
      stocksProvider.spotlight!.start!(widget, memory, t0 + SHOW_MS);
      return memory.get("turn");
    };
    // The first story showed at t0, so another waits.
    expect(hasStory(memory, t0 + SHOW_MS)).toBe(true);
    expect(turn()).toBe("story");
    expect(turn()).toBe("movers");
    expect(turn()).toBe("story");
    // With no movers, every turn with a story waiting is a story.
    memory.set("movers", { at: t0, movers: null });
    expect(turn()).toBe("story");
    expect(turn()).toBe("story");
  });
});

describe("company", () => {
  it("drops the endings that say nothing", () => {
    expect(company("Cloudflare, Inc.")).toBe("Cloudflare");
    expect(company("Oracle Corporation")).toBe("Oracle");
    expect(company("SELLAS Life Sciences Group, Inc")).toBe("SELLAS Life Sciences");
    expect(company("Abivax SA")).toBe("Abivax");
    expect(company("Group")).toBe("Group");
  });
});
