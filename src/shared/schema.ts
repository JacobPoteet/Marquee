import { z } from "zod";

// The shape of dashboard.yaml. The server validates the file against it, and
// the client renders the result, so both import the types from here.
//
// Every widget sits in a 12-column grid. `span` is its width in columns and
// `rows` its height in grid rows.

const placement = {
  span: z.number().int().min(1).max(12).default(12),
  rows: z.number().int().min(1).max(12).default(1),
  title: z.string().optional(),
};

const clock = z.object({
  type: z.literal("clock"),
  ...placement,
  format: z.enum(["12h", "24h"]).default("12h"),
  timezone: z.string().optional(),
  seconds: z.boolean().default(false),
});

const link = z.object({
  name: z.string(),
  url: z.url(),
  abbr: z.string().max(4).optional(),
});

const bookmarks = z.object({
  type: z.literal("bookmarks"),
  ...placement,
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
  theme: z.enum(["dark", "light"]).default("dark"),
  background: z
    .object({
      image: z.string().optional(),
      blur: z.number().min(0).max(40).default(0),
      dim: z.number().min(0).max(1).default(0.4),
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
