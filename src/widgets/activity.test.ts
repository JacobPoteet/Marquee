import { describe, expect, it } from "vitest";
import { parseConfig } from "../server/config.ts";
import { homelabProvider } from "./homelab/provider.ts";
import type { HomelabData } from "./homelab/schema.ts";
import { featured } from "./news/featured.ts";
import { newsProvider } from "./news/provider.ts";
import type { NewsData, Story } from "./news/schema.ts";
import { busySize, isTicker, shrinkSteps } from "./placement.ts";
import { proxmoxProvider } from "./proxmox/provider.ts";
import type { ProxmoxData } from "./proxmox/schema.ts";
import { qbittorrentProvider } from "./qbittorrent/provider.ts";
import type { QbittorrentData } from "./qbittorrent/schema.ts";
import type { WidgetOf, WidgetType } from "./schemas.ts";
import { tautulliProvider } from "./tautulli/provider.ts";
import type { TautulliData } from "./tautulli/schema.ts";

const NOW = Date.parse("2026-12-14T20:00:00Z");
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

function parse<T extends WidgetType>(yaml: string): WidgetOf<T> {
  const result = parseConfig(`pages: [{ name: Home, widgets: [${yaml}] }]`, { K: "k" });
  if (!result.ok) throw new Error(result.errors.join("; "));
  return result.config.pages[0]!.widgets[0] as WidgetOf<T>;
}

describe("busy and shrink sizes", () => {
  it("loads an old config with no busy or shrink fields and fills in the defaults", () => {
    const clock = parse<"clock">("{ type: clock, size: large }");
    expect(clock).toMatchObject({ size: "large", busy: "auto", shrink: true });
    expect(busySize(clock)).toBeNull();
  });

  it("grows a widget that reports activity one step, and a small tile to its type's busy form", () => {
    const base = { busy: "auto" as const };
    expect(busySize({ ...base, type: "tautulli", size: "small" })).toBe("large");
    expect(busySize({ ...base, type: "qbittorrent", size: "small" })).toBe("large");
    expect(busySize({ ...base, type: "homelab", size: "wide" })).toBe("large");
    expect(busySize({ ...base, type: "homelab", size: "large" })).toBeNull();
    expect(busySize({ ...base, type: "news", size: "wide", view: "crawl" })).toBeNull();
    expect(busySize({ ...base, type: "news", size: "wide", view: "rows" })).toBe("large");
  });

  it("leaves a ticker out of the grid: it never grows, whatever its busy size", () => {
    const news = parse<"news">('{ type: news, view: ticker, busy: large, feeds: ["https://example.com/feed"] }');
    const stocks = parse<"stocks">("{ type: stocks, view: ticker, symbols: [AAPL] }");
    expect(isTicker(news)).toBe(true);
    expect(isTicker(stocks)).toBe(true);
    expect(isTicker(parse<"news">('{ type: news, view: crawl, feeds: ["https://example.com/feed"] }'))).toBe(false);
    expect(isTicker(parse<"clock">("{ type: clock }"))).toBe(false);
    expect(busySize(news)).toBeNull();
  });

  it("takes a busy size from the config, or none, and ignores one no bigger than the quiet size", () => {
    expect(busySize({ type: "tautulli", size: "small", busy: "wide" })).toBe("wide");
    expect(busySize({ type: "tautulli", size: "small", busy: "none" })).toBeNull();
    expect(busySize({ type: "tautulli", size: "tall", busy: "wide" })).toBeNull();
    // Any widget may grow when the config says so; only auto needs activity.
    expect(busySize({ type: "clock", size: "small", busy: "large" })).toBe("large");
  });

  it("shrinks large to wide or tall, then small", () => {
    expect(shrinkSteps("large")).toEqual([["wide", "tall"], ["small"]]);
    expect(shrinkSteps("tall")).toEqual([["small"]]);
    // A square tile, such as the cameras, never turns wide or tall.
    expect(shrinkSteps("large", ["small", "large"])).toEqual([["small"]]);
    // Downloads never turn tall: large gives wide, then small.
    expect(shrinkSteps("large", ["small", "wide", "large"])).toEqual([["wide"], ["small"]]);
    expect(shrinkSteps("small")).toEqual([]);
  });
});

describe("levels", () => {
  const any = {} as never;

  it("homelab: alert once a service has been down a minute, and settles after two", () => {
    const data = (since: string, up = false): HomelabData => ({ services: [{ up: true, since: ago(60), history: [] }, { up, since, history: [] }] });
    const level = homelabProvider.activity!.level;
    expect(level(any, data(ago(0.5)), NOW)).toBe("quiet");
    expect(level(any, data(ago(1)), NOW)).toBe("alert");
    expect(level(any, data(ago(5), true), NOW)).toBe("quiet");
    expect(homelabProvider.activity!.settle).toBe(120_000);
  });

  it("proxmox: alert above 90% CPU or memory, after five minutes", () => {
    const data = (cpu: number, used: number): ProxmoxData => ({ cpu, memory: { used, total: 100 }, storage: null, nodes: [], guests: { running: 0, stopped: 0 } });
    const level = proxmoxProvider.activity!.level;
    expect(level(any, data(0.5, 50), NOW)).toBe("quiet");
    expect(level(any, data(0.95, 50), NOW)).toBe("alert");
    expect(level(any, data(0.2, 92), NOW)).toBe("alert");
    expect(proxmoxProvider.activity!.rise).toBe(300_000);
  });

  it("tautulli: active while anyone streams", () => {
    const level = tautulliProvider.activity!.level;
    const none: TautulliData = { streams: [], library: null };
    expect(level(any, none, NOW)).toBe("quiet");
    expect(level(any, { ...none, streams: [{ id: "1", title: "A", user: "u", mode: "Direct play", paused: false, progress: 0.2 }] }, NOW)).toBe("active");
  });

  it("qbittorrent: active while anything downloads", () => {
    const level = qbittorrentProvider.activity!.level;
    const idle: QbittorrentData = { clients: [], down: 0, up: 0, active: [] };
    expect(level(any, idle, NOW)).toBe("quiet");
    expect(level(any, { ...idle, active: [{ name: "x", client: "c", progress: 0.1, speed: 1, eta: 60 }] }, NOW)).toBe("active");
  });

  it("news: active while a top story or a story several feeds carry holds the top slot", () => {
    const news = parse<"news">("{ type: news, feeds: [https://example.com/rss], top_minutes: 10 }");
    const story = (published: string, also: string[] = []): Story => ({ title: "T", link: null, source: "AP", also, published, summary: "" });
    const level = newsProvider.activity!.level;

    const top: NewsData = { stories: [story(ago(3))], failed: [], topCandidates: [0] };
    expect(featured(news, top, NOW)).toMatchObject({ kind: "top", index: 0 });
    expect(level(news, top, NOW)).toBe("active");
    expect(level(news, top, NOW + 8 * 60_000)).toBe("quiet");

    const breaking: NewsData = { stories: [story(ago(30)), story(ago(5), ["Reuters"])], failed: [], topCandidates: [] };
    expect(featured(news, breaking, NOW)).toMatchObject({ kind: "breaking", index: 1 });
    expect(level(news, breaking, NOW + 11 * 60_000)).toBe("quiet");

    const off = { ...news, top_minutes: 0 };
    expect(level(off, top, NOW)).toBe("quiet");
  });
});
