import { z } from "zod";
import type { WidgetState } from "../widgets/provider.ts";
import { widgetSchema } from "../widgets/schemas.ts";

// The shape of dashboard.yaml. The server validates the file against it, and
// the client renders the result, so both import the types from here. Each
// widget type's own fields live in src/widgets/<type>/schema.ts.

export { tileSizes, type TileSize } from "../widgets/placement.ts";
export { widgetSchema, type Widget, type WidgetOf, type WidgetType } from "../widgets/schemas.ts";
export type { WidgetState } from "../widgets/provider.ts";

const page = z.object({
  name: z.string(),
  widgets: z.array(widgetSchema),
});

export const wallpaperSchema = z.object({
  name: z.string().min(1),
  light: z.string().min(1),
  dark: z.string().min(1).optional(),
});

export type Wallpaper = z.infer<typeof wallpaperSchema>;

export const configSchema = z.object({
  title: z.string().default("Marquee"),
  // Ivory glass suits most daylight photos; slate suits dark ones.
  tiles: z.enum(["ivory", "slate"]).default("ivory"),
  // Light or dark for the whole wall: tiles, sheets and the wallpaper's own
  // version. `auto` follows the screen's system appearance.
  theme: z.enum(["light", "dark", "auto"]).default("light"),
  background: z
    .object({
      // Wallpapers in light and dark pairs, like a Mac's dynamic desktop. The
      // dark one shows in the dark theme; a pair with none dims its light one.
      wallpapers: z.array(wallpaperSchema).default([]),
      // The one on screen: a wallpaper's name, `valley` for the painted
      // valley, or `folder` for the photo folder. Unset, a folder wins, then
      // `image`, then the valley.
      wallpaper: z.string().optional(),
      // One photo by URL.
      image: z.string().optional(),
      // A folder of photos on the server, relative to dashboard.yaml. Marquee
      // shows them in turn, `every` minutes each. A folder wins over `image`.
      folder: z.string().optional(),
      every: z.number().min(1).default(60),
      blur: z.number().min(0).max(40).default(0),
      dim: z.number().min(0).max(1).default(0),
    })
    .optional(),
  pages: z.array(page).min(1),
  // How the wall paces its changes. One tile grows or shrinks at a time,
  // `gap` seconds apart (an alert skips the line). After `idle` minutes with
  // nothing moving, a widget with something to show takes a turn in the
  // spotlight for `hold` minutes. `spotlight: false` keeps a still wall still.
  director: z
    .object({
      gap: z.number().min(0).default(20),
      spotlight: z.boolean().default(true),
      idle: z.number().min(1).default(10),
      hold: z.number().min(0.5).default(2),
    })
    .optional(),
});

export type DashboardConfig = z.infer<typeof configSchema>;

// What GET /api/config returns and what the `config` SSE event carries.
// `errors` lists what is wrong with the file on disk. When the file breaks
// after a good load, `config` keeps the last good version so the screen stays up.
// This copy has every secret stripped; only the server holds the full config.
export type ConfigState = {
  config: DashboardConfig | null;
  errors: string[];
  loadedAt: string;
};

// Widget data, keyed by `<page>.<widget index>`. The `widgets` SSE event
// carries all of it on connect, and a `widget` event one entry as it changes.
export type WidgetStates = Record<string, WidgetState>;
export const widgetId = (page: number, index: number) => `${page}.${index}`;
