import { z } from "zod";
import { placement, showModes } from "../placement.ts";

// One ICS feed. Google's "Secret address in iCal format" lets anyone with it
// read the calendar, so keep it in .env and write `url: "${CAL_HOME}"`. The
// server strips `url` from what screens see either way.
const feed = z.object({
  url: z.string().min(1),
  // Unset, the calendar's own name from the feed.
  name: z.string().optional(),
});

export const calendarSchema = z.object({
  type: z.literal("calendar"),
  ...placement("tall"),
  title: z.string().default("Calendar"),
  calendars: z.array(feed).min(1),
  // On standby by default: the tile takes turns on the wall while anything is
  // coming up in its days, and comes up for an event about to start or one
  // just added. With nothing ahead the clock says "Nothing on" under its date.
  // `show: always` keeps the tile up.
  show: z.enum(showModes).default("standby"),
  // Today and the days after it, this many in all.
  days: z.number().int().min(1).max(14).default(3),
  // Minutes between checks of the feeds.
  every: z.number().min(5).default(15),
  // An event this many minutes away grows the tile, until it has started.
  soon: z.number().min(0).default(15),
});

export type CalendarEvent = {
  id: string;
  title: string;
  // ISO times, or for an all-day event the dates as YYYY-MM-DD, the end
  // being the day after the last, as ICS writes it.
  start: string;
  end: string;
  allDay: boolean;
  // The calendar it came from, by name.
  calendar: string;
  location: string | null;
};

// Events that overlap the days the tile shows, soonest first, and the names
// of calendars that failed this time.
export type CalendarData = { events: CalendarEvent[]; failed: string[] };
