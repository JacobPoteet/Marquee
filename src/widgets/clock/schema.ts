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
});
