import { z } from "zod";
import { placement } from "../placement.ts";

// One *arr app: where it is and its API key (Settings, General). Write the key
// as ${NAME} and keep it in .env.
const app = z.object({
  url: z.url(),
  key: z.string().min(1),
});

export const arrSchema = z
  .object({
    type: z.literal("arr"),
    ...placement("tall"),
    // Seconds between checks of the queue, missing and grab counts. The full
    // series and movie lists are read every 15 minutes at most.
    every: z.number().min(15).default(60),
    // Days of the Sonarr and Radarr calendars to show in a large tile.
    days: z.number().int().min(1).max(31).default(7),
    sonarr: app.optional(),
    radarr: app.optional(),
    prowlarr: app.optional(),
  })
  .refine((w) => w.sonarr || w.radarr || w.prowlarr, { message: "give at least one of sonarr, radarr or prowlarr" });

// What the provider sends the tile. Each app reports on its own, so one that
// is down shows on its own line and the others keep their numbers.
export type AppResult<T> = ({ ok: true } & T) | { ok: false; error: string };
export type Upcoming = { title: string; detail: string; at: string; app: "sonarr" | "radarr" };
export type ArrData = {
  sonarr?: AppResult<{ series: number; missing: number; queued: number }>;
  radarr?: AppResult<{ movies: number; missing: number; queued: number }>;
  prowlarr?: AppResult<{ grabs: number; queries: number; failures: number }>;
  upcoming: Upcoming[];
  // Episodes and films imported in the last ADDED_MS, newest first. The tile
  // grows to show them.
  added?: Upcoming[];
};

export const ADDED_MS = 30 * 60_000;
