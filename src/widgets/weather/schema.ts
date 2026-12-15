import { z } from "zod";
import { placement } from "../placement.ts";
import { location } from "./location.ts";

export const weatherSchema = z.object({
  type: z.literal("weather"),
  ...placement("wide"),
  title: z.string().optional(),
  ...location.shape,
});
