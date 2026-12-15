import { z } from "zod";
import { placement } from "../placement.ts";

// Pi-hole v6. `password` is the web interface password or an app password
// (Settings, Web interface / API, Configure app password); leave it out if
// the Pi-hole has none. Keep it in .env.
export const piholeSchema = z.object({
  type: z.literal("pihole"),
  ...placement("tall"),
  title: z.string().default("Pi-hole"),
  url: z.url(),
  password: z.string().optional(),
  // Seconds between checks.
  every: z.number().min(10).default(60),
});

export type PiholeData = {
  total: number;
  blocked: number;
  // 0 to 100, as Pi-hole reports it.
  percent: number;
  domains: number;
  // False when someone switched blocking off.
  blocking: boolean;
  // Blocked queries per hour over the last 24 hours, oldest first.
  hourly: number[];
};
