import { z } from "zod";
import type { WidgetState } from "../widgets/provider.ts";
import { widgetSchema, type Widget } from "../widgets/schemas.ts";
import { dailySchema } from "./daily.ts";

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

// A dynamic wallpaper: frames set through the sun's day, like a Mac's. Give
// two links, `light` and `dark`, for a simple one that changes at sunrise and
// sunset, or a `folder` that `npm run wallpaper` made from a .heic, relative
// to dashboard.yaml. A wallpaper with no dark frame dims its light one.
export const wallpaperSchema = z
  .object({
    name: z.string().min(1),
    light: z.string().min(1).optional(),
    dark: z.string().min(1).optional(),
    folder: z.string().min(1).optional(),
  })
  .refine((wallpaper) => wallpaper.light !== undefined || wallpaper.folder !== undefined, "A wallpaper needs a light link or a folder");

export type Wallpaper = z.infer<typeof wallpaperSchema>;

// How full standby widgets keep the wall: one at a time with gaps between,
// up to two, up to three, or as many as there is room for.
export const CLUTTER = ["minimal", "light", "balanced", "full"] as const;

export const configSchema = z.object({
  title: z.string().default("Marquee"),
  // Ivory glass suits most daylight photos; slate suits dark ones.
  tiles: z.enum(["ivory", "slate"]).default("ivory"),
  // Light or dark for the whole wall: tiles, sheets and the wallpaper's light
  // or dark frame. `auto` follows the sun: dark from sunset to sunrise, and a
  // dynamic wallpaper through each of its frames. With no location to find
  // the sun by, `auto` follows the screen's system appearance.
  theme: z.enum(["light", "dark", "auto"]).default("light"),
  // Where the wall is, for the sun. Unset, the first clock or weather tile's
  // place stands in.
  location: z
    .object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
    })
    .optional(),
  background: z
    .object({
      // Dynamic wallpapers to choose from.
      wallpapers: z.array(wallpaperSchema).default([]),
      // The one on screen: a dynamic wallpaper's name, `valley` for the painted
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
  // The daily page: a passage, the day ahead and a writing timer, on the first
  // open of each day (src/shared/daily.ts). Left out, there is none.
  daily: dailySchema.optional(),
  pages: z.array(page).min(1),
  // How the wall paces its changes. One tile grows or shrinks at a time,
  // `gap` seconds apart (an alert skips the line). After `idle` minutes with
  // nothing moving, a widget with something to show takes a turn in the
  // spotlight for `hold` minutes. A tile that can show something else without
  // moving, such as the markets' movers or the clock's forecast, does so every
  // `turns` minutes for `hold`, whatever the rest of the wall is doing.
  // Standby widgets come and go in the wall's free room, each up for `stay`
  // minutes or longer. `clutter` is how full they keep the wall.
  // `spotlight: false` keeps a still wall still and stops the turns; a standby
  // widget then comes up only while it is busy or has something new.
  director: z
    .object({
      gap: z.number().min(0).default(20),
      spotlight: z.boolean().default(true),
      idle: z.number().min(1).default(10),
      hold: z.number().min(0.5).default(2),
      turns: z.number().min(1).default(8),
      stay: z.number().min(1).default(15),
      clutter: z.enum(CLUTTER).default("balanced"),
    })
    .optional(),
});

export type Clutter = (typeof CLUTTER)[number];
// As the server reads it: a widget that cannot run yet keeps its place on the
// page as an `unready` one, which the file itself never holds.
export type DashboardConfig = Omit<z.infer<typeof configSchema>, "pages"> & { pages: { name: string; widgets: Widget[] }[] };

// What GET /api/config returns and what the `config` SSE event carries.
// `errors` says why the file on disk cannot be read at all, such as broken
// YAML; `config` then keeps the last good version so the screen stays up. A
// part of it Marquee cannot use is no error: /api/setup has a note of it.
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
