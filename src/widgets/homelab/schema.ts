import { z } from "zod";
import { placement } from "../placement.ts";

const service = z
  .object({
    name: z.string(),
    // Where a click on the service goes.
    url: z.url(),
    // What the check calls, when it differs from `url`: another URL, or
    // host:port for a plain TCP check of something with no web page.
    check: z.string().optional(),
    // A dashboard-icons name such as `sonarr`, or an image URL.
    icon: z.string().optional(),
  })
  .refine((s) => s.check === undefined || isCheck(s.check), {
    message: "check must be an http(s) URL or host:port",
    path: ["check"],
  });

export function isCheck(value: string): boolean {
  if (/^https?:\/\//i.test(value)) return URL.canParse(value);
  return /^[a-z0-9.-]+:\d{1,5}$/i.test(value) || /^\[[0-9a-f:]+\]:\d{1,5}$/i.test(value);
}

export const homelabSchema = z.object({
  type: z.literal("homelab"),
  ...placement("tall"),
  // Seconds between checks.
  every: z.number().min(5).default(30),
  services: z.array(service).min(1),
});

// What the provider sends the tile: one entry per service, in config order.
// `history` holds the last checks, oldest first. `since` is when the service
// last changed between up and down.
export type ServiceStatus = { up: boolean; ms?: number; reason?: string; since: string; history: boolean[] };
export type HomelabData = { services: ServiceStatus[] };
