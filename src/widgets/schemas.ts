import { z } from "zod";
import { arrSchema } from "./arr/schema.ts";
import { bookmarksSchema } from "./bookmarks/schema.ts";
import { calendarSchema } from "./calendar/schema.ts";
import { clockSchema } from "./clock/schema.ts";
import { githubSchema } from "./github/schema.ts";
import { habitsSchema } from "./habits/schema.ts";
import { homebridgeSchema } from "./homebridge/schema.ts";
import { protectSchema } from "./protect/schema.ts";
import { homelabSchema } from "./homelab/schema.ts";
import { lunchspecialSchema } from "./lunchspecial/schema.ts";
import { newsSchema } from "./news/schema.ts";
import { piholeSchema } from "./pihole/schema.ts";
import { proxmoxSchema } from "./proxmox/schema.ts";
import { qbittorrentSchema } from "./qbittorrent/schema.ts";
import { searchSchema } from "./search/schema.ts";
import { sportsSchema } from "./sports/schema.ts";
import { stocksSchema } from "./stocks/schema.ts";
import { tautulliSchema } from "./tautulli/schema.ts";
import { weatherSchema } from "./weather/schema.ts";

// Every widget type's config schema. Adding a widget: make its folder under
// src/widgets/<type>/ with schema.ts and View.tsx (and provider.ts if it
// fetches data), then list it here, in providers.ts if it has one, and in views.ts.
export const widgetSchema = z.discriminatedUnion("type", [clockSchema, bookmarksSchema, homelabSchema, arrSchema, qbittorrentSchema, tautulliSchema, piholeSchema, proxmoxSchema, weatherSchema, stocksSchema, newsSchema, searchSchema, homebridgeSchema, protectSchema, sportsSchema, calendarSchema, githubSchema, lunchspecialSchema, habitsSchema]);

export type Widget = z.infer<typeof widgetSchema>;
export type WidgetType = Widget["type"];
export type WidgetOf<T extends WidgetType> = Extract<Widget, { type: T }>;

export const widgetTypes = widgetSchema.options.map((option) => option.shape.type.value) as WidgetType[];
