import { z } from "zod";
import { placement } from "../placement.ts";

const link = z.object({
  name: z.string(),
  url: z.url(),
  abbr: z.string().max(4).optional(),
  // The site's icon, filled in when a bookmark is added from the wall.
  icon: z.url().optional(),
});

export const bookmarksSchema = z.object({
  type: z.literal("bookmarks"),
  ...placement("wide"),
  groups: z.array(
    z.object({
      name: z.string(),
      links: z.array(link).min(1),
    }),
  ),
});
