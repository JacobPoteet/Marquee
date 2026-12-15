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
  // On a still wall the director may show off a large clock's forecast for
  // a while, the time set smaller over it. auto shows the next 24 hours one
  // turn and the next 10 days the next; hourly or days keeps to one; none
  // keeps the clock as it is.
  forecast: z.enum(["auto", "hourly", "days", "none"]).default("auto"),
});
