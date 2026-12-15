import { z } from "zod";
import { placement } from "../placement.ts";

export const clockSchema = z.object({
  type: z.literal("clock"),
  ...placement("large"),
  format: z.enum(["12h", "24h"]).default("12h"),
  timezone: z.string().optional(),
  seconds: z.boolean().default(false),
});
