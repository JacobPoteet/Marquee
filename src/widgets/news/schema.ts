import { z } from "zod";
import { placement } from "../placement.ts";

// A feed is an RSS or Atom URL, or one with a name to show instead of the
// feed's own title.
const feed = z.union([
  z.url().transform((url) => ({
    url,
    name: undefined as string | undefined,
    top: true,
    only: undefined as string[] | undefined,
    skip: undefined as string[] | undefined,
    max_age: undefined as number | undefined,
  })),
  z.object({
    url: z.url(),
    name: z.string().optional(),
    // Whether this feed's newest story may take the top-story slot.
    top: z.boolean().default(true),
    // Keep only this feed's stories that match one of these: a part of the
    // story's address, such as /news/local/, or one of its categories, such
    // as Local. For a local station's feed that mixes in national stories.
    only: z.array(z.string().min(1)).min(1).optional(),
    // Drop this feed's stories whose headline contains one of these, such as
    // Obituary, ignoring case.
    skip: z.array(z.string().min(1)).min(1).optional(),
    // Hours this feed's stories stay, in place of the tile's max_age: a
    // search for a small town finds a story every few days.
    max_age: z.number().min(1).optional(),
  }),
]);

export const newsSchema = z.object({
  type: z.literal("news"),
  ...placement("wide"),
  title: z.string().default("News"),
  feeds: z.array(feed).min(1),
  // rows: the top story and headlines under it. crawl: one scrolling line.
  // ticker: that line in a band along the bottom of the screen, outside the
  // grid, so `size` does not apply.
  view: z.enum(["rows", "crawl", "ticker"]).default("rows"),
  // Stories that mention one of these in their headline or first lines,
  // such as your town, lead the headlines and the crawl for their first 12
  // hours, newest first; after that they take their place by date.
  prefer: z.array(z.string().min(1)).default([]),
  // Stories older than this many hours are dropped.
  max_age: z.number().min(1).default(24),
  // A story newer than this many minutes takes the top slot, with its first
  // sentence, until it ages out. 0 turns the top story off.
  top_minutes: z.number().min(0).default(10),
  // Minutes between checks.
  every: z.number().min(1).default(5),
});

export type Story = {
  title: string;
  link: string | null;
  // The publisher, such as Associated Press through Yahoo, or the feed's name.
  source: string;
  // Other feeds that carried the same story.
  also: string[];
  published: string;
  summary: string;
};

export type NewsData = {
  stories: Story[];
  // Feeds that failed this time, by name, with the reason.
  failed: Array<{ name: string; error: string }>;
  // Which stories may be the top story, by index into `stories`.
  topCandidates: number[];
};
