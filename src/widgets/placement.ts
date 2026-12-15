import { z } from "zod";

// Every widget sits on the 6 by 4 grid in one of four tile shapes, and may
// carry a title. A widget's schema spreads `placement(defaultSize)` into its fields.
//
// `size` is the quiet size. A widget that reports activity (a stream, a down
// service) grows to its `busy` size while it is busy, and any widget may
// shrink while quiet to make room, unless `shrink` is false.

export const tileSizes = ["small", "wide", "tall", "large"] as const;
export type TileSize = (typeof tileSizes)[number];

export const busySizes = [...tileSizes, "auto", "none"] as const;

export const placement = (size: TileSize) => ({
  size: z.enum(tileSizes).default(size),
  title: z.string().optional(),
  // The size while busy. auto: one step up from `size`, for widgets that
  // report activity. none: never grows.
  busy: z.enum(busySizes).default("auto"),
  // Whether the tile may give up room to a busy neighbour while it is quiet.
  shrink: z.boolean().default(true),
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
  qbittorrent: "tall",
  homebridge: "tall",
  protect: "large",
  arr: "large",
  news: "large",
  stocks: "wide",
  weather: "wide",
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

// Widget types whose tile is always square, small or large, such as camera
// pictures that a wide or tall tile would crop.
export const squareTypes: ReadonlySet<string> = new Set(["protect"]);

// Smaller sizes a quiet tile may take to make room, one step at a time, each
// fitting inside the tile's own shape: large gives wide or tall, those give
// small. A square tile goes from large straight to small.
export function shrinkSteps(size: TileSize, square = false): TileSize[][] {
  if (size === "large") return square ? [["small"]] : [["wide", "tall"], ["small"]];
  if (size === "small") return [];
  return [["small"]];
}
