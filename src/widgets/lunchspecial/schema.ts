import { z } from "zod";
import { placement } from "../placement.ts";

// LunchSpecial, the daily dish guessing game: who played today, the week
// beside the one before it, and how far ahead the Specials are booked.
// `password` is the live site's /admin password; keep it in .env.
export const lunchspecialSchema = z.object({
  type: z.literal("lunchspecial"),
  ...placement("tall"),
  title: z.string().default("Lunch Special"),
  url: z.url().default("https://lunchspecial.app"),
  password: z.string().min(1),
  // Seconds between checks.
  every: z.number().min(60).default(300),
});

// A player is a device that started a round. Days roll over at midnight
// Eastern, as the game does.
export type LunchData = {
  today: { new: number; returning: number };
  // Games started today, a few fewer or more than usual by this hour, or null
  // while there is too little history to say.
  started: number;
  ahead: number | null;
  // Today has drawn a crowd: more games than chance puts in a usual day.
  crowd: boolean;
  // The latest game's start, as an ISO time.
  last: string | null;
  // Players on each of the last 14 complete days, oldest first.
  days: { date: string; players: number }[];
  // Players over each of the last five weeks, oldest first, ending yesterday.
  weeks: { from: string; players: number }[];
  // Last week against the one before, and whether it is more than chance.
  change: { delta: number; clear: boolean };
  // The Special's finished rounds over the last seven days.
  won: { n: number; of: number };
  // Days in a row with a booked Special, today included.
  booked: number;
};
