import { z } from "zod";
import { placement } from "../placement.ts";
import { location } from "../weather/location.ts";

export const clockSchema = z.object({
  type: z.literal("clock"),
  ...placement("large"),
  format: z.enum(["12h", "24h"]).default("12h"),
  timezone: z.string().optional(),
  seconds: z.boolean().default(false),
  // Shows now, and today's high and low, under the date.
  weather: location.optional(),
  // A large clock with weather gives most of the tile to a forecast and sets
  // the time smaller. auto takes turns between the next 12 hours and the
  // next 10 days, `swap` seconds each; hourly or days keeps one; none keeps
  // the large time with the weather now under it.
  forecast: z.enum(["auto", "hourly", "days", "none"]).default("auto"),
  swap: z.number().min(5).default(20),
});
