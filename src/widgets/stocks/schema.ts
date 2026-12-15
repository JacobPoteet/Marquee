import { z } from "zod";
import { placement } from "../placement.ts";
import type { StockStory } from "./stories.ts";

// A symbol as Yahoo Finance writes it: AAPL, ^GSPC for the S&P 500, BTC-USD,
// or a label of your own beside it.
const symbol = z.union([
  z.string().min(1).transform((symbol) => ({ symbol, label: undefined as string | undefined })),
  z.object({ symbol: z.string().min(1), label: z.string().optional() }),
]);

export const stocksSchema = z.object({
  type: z.literal("stocks"),
  ...placement("wide"),
  title: z.string().default("Markets"),
  symbols: z.array(symbol).min(1),
  // rows: a row per symbol with a day sparkline. crawl: one line that
  // scrolls along the tile, for many symbols. ticker: that line in a band
  // along the bottom of the screen, outside the grid, so `size` does not apply.
  // movers: the first symbol large, then what is trending on Yahoo Finance
  // and the day's biggest gainers and losers.
  view: z.enum(["rows", "crawl", "ticker", "movers"]).default("rows"),
  // Rows view: offer the movers to the director, which shows them in place
  // of the rows for a while on a still wall, in turn with other tiles.
  movers: z.boolean().default(false),
  // A new Yahoo Finance story about the symbols drops in above the rows for
  // a few minutes, at most once every 45 minutes. Rows view only.
  headlines: z.boolean().default(true),
  // Where quotes come from. Yahoo needs no key.
  source: z.enum(["yahoo"]).default("yahoo"),
});

export type Session = "pre" | "open" | "after" | "closed";

export type Quote = {
  symbol: string;
  label: string;
  name: string;
  price: number;
  // Against the previous close.
  change: number;
  percent: number;
  // A trade in pre-market or after hours, when there is one.
  extended: { price: number; percent: number } | null;
  // The day so far, oldest first, and the previous close it moves from.
  spark: number[];
  previousClose: number;
  session: Session | "always";
};

// One stock in a movers list. `percent` is against the previous close.
export type Mover = { symbol: string; name: string; price: number; percent: number };
export type Movers = { trending: Mover[]; gainers: Mover[]; losers: Mover[] };

export type StocksData = {
  // The first exchange-traded symbol's session, for the badge.
  session: Session | null;
  quotes: Array<Quote | { symbol: string; label: string; error: string }>;
  // The story above the rows, while it shows.
  story?: StockStory | null;
  // The movers view's lists, or null when Yahoo would not give them.
  movers?: Movers | null;
};
