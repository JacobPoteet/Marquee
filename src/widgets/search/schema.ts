import { z } from "zod";
import { placement } from "../placement.ts";

export const engines = {
  google: { name: "Google", url: "https://www.google.com/search?q={query}" },
  duckduckgo: { name: "DuckDuckGo", url: "https://duckduckgo.com/?q={query}" },
  bing: { name: "Bing", url: "https://www.bing.com/search?q={query}" },
  brave: { name: "Brave", url: "https://search.brave.com/search?q={query}" },
  kagi: { name: "Kagi", url: "https://kagi.com/search?q={query}" },
  startpage: { name: "Startpage", url: "https://www.startpage.com/search?q={query}" },
} as const;

export type EngineName = keyof typeof engines;

// A named engine, or any search URL with {query} where the words go.
const engine = z.union([
  z.enum(Object.keys(engines) as [EngineName, ...EngineName[]]),
  z
    .url()
    .refine((url) => url.includes("{query}"), { message: "a custom engine URL needs {query} where the search words go" })
    .refine((url) => /^https?:/i.test(url), { message: "a custom engine URL must be http or https" }),
]);

export const searchSchema = z.object({
  type: z.literal("search"),
  ...placement("wide"),
  engine: engine.default("google"),
  // A name for a custom engine, shown as "Search <name> for ...".
  engine_name: z.string().optional(),
  // Open results in a new tab, so the wall stays put.
  new_tab: z.boolean().default(true),
});
