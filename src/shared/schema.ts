import { z } from "zod";

// The shape of dashboard.yaml. The server validates the file against it, and
// the client renders the result, so both import the types from here.
//
// Widgets sit on a 6 by 4 grid that fills the screen. `size` picks one of four
// tile shapes; the grid packs them in the order the file lists them.

export const tileSizes = ["small", "wide", "tall", "large"] as const;
export type TileSize = (typeof tileSizes)[number];

const placement = (size: TileSize) => ({
  size: z.enum(tileSizes).default(size),
  title: z.string().optional(),
});

const clock = z.object({
  type: z.literal("clock"),
  ...placement("large"),
  format: z.enum(["12h", "24h"]).default("12h"),
  timezone: z.string().optional(),
  seconds: z.boolean().default(false),
});

const link = z.object({
  name: z.string(),
  url: z.url(),
  abbr: z.string().max(4).optional(),
  // The site's icon, filled in when a bookmark is added from the wall.
  icon: z.url().optional(),
});

const bookmarks = z.object({
  type: z.literal("bookmarks"),
  ...placement("wide"),
  groups: z.array(
    z.object({
      name: z.string(),
      links: z.array(link).min(1),
    }),
  ),
});

export const widgetSchema = z.discriminatedUnion("type", [clock, bookmarks]);

const page = z.object({
  name: z.string(),
  widgets: z.array(widgetSchema),
});

export const configSchema = z.object({
  title: z.string().default("Marquee"),
  // Ivory glass suits most daylight photos; slate suits dark ones.
  tiles: z.enum(["ivory", "slate"]).default("ivory"),
  background: z
    .object({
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
});

export type DashboardConfig = z.infer<typeof configSchema>;
export type Widget = z.infer<typeof widgetSchema>;
export type WidgetOf<T extends Widget["type"]> = Extract<Widget, { type: T }>;

// What GET /api/config returns and what the `config` SSE event carries.
// `errors` lists what is wrong with the file on disk. When the file breaks
// after a good load, `config` keeps the last good version so the screen stays up.
export type ConfigState = {
  config: DashboardConfig | null;
  errors: string[];
  loadedAt: string;
};
