import { z } from "zod";
import { placement, showModes } from "../placement.ts";

// How often you write in Day One, and the same day in years past. The tile
// holds dates and counts alone, since every screen gets its data. An entry's
// words open in a window, only on the PC that runs Marquee
// (src/server/entries.ts).

export const journalSchema = z.object({
  type: z.literal("journal"),
  ...placement("wide"),
  title: z.string().default("Journal"),
  // Day One journals, by name or id. Left out, the one the daily page writes to.
  journals: z.array(z.string().min(1)).min(1).optional(),
  // The years with an entry on today's date, or within three days of it.
  on_this_day: z.boolean().default(true),
  // Minutes between looks for entries written elsewhere, such as on a phone.
  sync: z.number().int().min(15).max(1440).default(60),
  // On standby by default: the tile takes turns on the wall, and comes up
  // when a day has something to look back on. `show: always` keeps it up.
  show: z.enum(showModes).default("standby"),
});

// `day`: today's date in years past. `week`: nothing on it, but near it.
// `days` run from the latest.
export type Memories = { kind: "day" | "week"; days: string[] };

export type JournalData = {
  today: string;
  // The last 53 weeks, from a Sunday to today: 0 for nothing, 1 to 4 for how
  // much was written, - before the first entry.
  days: string;
  streak: number;
  best: number;
  // Missed yesterday, so missing today would end the streak.
  atRisk: boolean;
  wrote: boolean;
  // Days written this calendar year.
  year: number;
  memories: Memories | null;
  // Why entries from elsewhere are not coming in, while the rest still shows.
  behind: string | null;
};
