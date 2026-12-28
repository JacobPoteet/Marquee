import { z } from "zod";

// Every widget sits on the 6 by 4 grid in one of four tile shapes, and may
// carry a title. A widget's schema spreads `placement(defaultSize)` into its fields.
//
// `size` is the quiet size. A widget that reports activity (a stream, a down
// service) grows to its `busy` size while it is busy, and any widget may
// shrink while quiet to make room, unless `shrink` is false.
//
// `show` puts the widget on the wall always, on standby, or nowhere. A
// standby widget keeps fetching and waits off the wall. It comes up while it
// is busy, such as a tracked team's live game, when it has something new, and
// otherwise when its turn comes round. Busy, it takes the slot of an idle tile
// (Plex with no streams, markets shut), trying `replaces` in order: widget
// types or titles. Without `replaces`, the last-listed idle tile goes first.
// With no idle tile to take, quiet tiles shrink to make room. For news or a
// turn it sits in free cells, or an idle tile's slot, and shrinks nothing.

export const tileSizes = ["small", "wide", "tall", "large"] as const;
export type TileSize = (typeof tileSizes)[number];

export const busySizes = [...tileSizes, "auto", "none"] as const;

export const showModes = ["always", "standby", "off"] as const;
export type ShowMode = (typeof showModes)[number];

export const placement = (size: TileSize) => ({
  size: z.enum(tileSizes).default(size),
  title: z.string().optional(),
  // The size while busy. auto: one step up from `size`, for widgets that
  // report activity. none: never grows.
  busy: z.enum(busySizes).default("auto"),
  // Whether the tile may give up room to a busy neighbour while it is quiet.
  shrink: z.boolean().default(true),
  show: z.enum(showModes).default("always"),
  // For a standby widget: the idle tiles it may take the place of, in order,
  // by widget type (tautulli) or title (Markets).
  replaces: z.array(z.string().min(1)).optional(),
  // For a standby widget: whether it takes turns on the wall. Without turns it
  // comes up only while it is busy or has something new.
  rotate: z.boolean().default(true),
});

export const span: Record<TileSize, { w: number; h: number }> = {
  small: { w: 1, h: 1 },
  wide: { w: 2, h: 1 },
  tall: { w: 1, h: 2 },
  large: { w: 2, h: 2 },
};

export const area = (size: TileSize) => span[size].w * span[size].h;

// What a small tile grows to under `busy: auto`, for each widget type that
// reports activity. A wide or tall tile grows to large.
const growsFromSmall: Partial<Record<string, TileSize>> = {
  homelab: "large",
  proxmox: "large",
  tautulli: "large",
  qbittorrent: "large",
  homebridge: "tall",
  protect: "large",
  arr: "large",
  news: "large",
  stocks: "wide",
  weather: "wide",
  sports: "wide",
  calendar: "tall",
  github: "wide",
  lunchspecial: "tall",
  habits: "wide",
};

type Placed = { type: string; size: TileSize; busy: (typeof busySizes)[number]; view?: unknown };

// A widget shown as a ticker runs along the bottom of the screen, outside the
// grid, so the fitter leaves it out.
export function isTicker(widget: object): boolean {
  return "view" in widget && widget.view === "ticker";
}

// The size a widget takes while busy, or null when it never grows.
export function busySize(widget: Placed): TileSize | null {
  if (widget.busy === "none" || isTicker(widget)) return null;
  let size: TileSize | undefined;
  if (widget.busy !== "auto") size = widget.busy;
  else if (!(widget.type in growsFromSmall)) return null;
  // A headline crawl shows a top story as a pinned line, so it keeps its size.
  else if (widget.type === "news" && widget.view === "crawl") return null;
  else size = widget.size === "small" ? growsFromSmall[widget.type] : "large";
  return size && area(size) > area(widget.size) ? size : null;
}

// Widget types that only work in some shapes, so the fitter never shrinks
// them into another: camera pictures are cropped by a wide or tall tile, and
// a download's name needs a tile's full width. Their schemas allow only these.
export const shapes: Partial<Record<string, readonly TileSize[]>> = {
  protect: ["small", "large"],
  qbittorrent: ["small", "wide", "large"],
};

// Widget types that give up room only after every other tile has: the cameras
// are the picture people look at the wall for, so they stay large while
// anything else can shrink.
export const shrinkLast: ReadonlySet<string> = new Set(["protect"]);

// Smaller sizes a quiet tile may take to make room, one step at a time, each
// fitting inside the tile's own shape: large gives wide or tall, those give
// small. `allowed` keeps to a widget's own shapes, so a square tile goes from
// large straight to small.
export function shrinkSteps(size: TileSize, allowed?: readonly TileSize[]): TileSize[][] {
  if (allowed) return shrinkSteps(size).map((step) => step.filter((s) => allowed.includes(s))).filter((step) => step.length > 0);
  if (size === "large") return [["wide", "tall"], ["small"]];
  if (size === "small") return [];
  return [["small"]];
}
