import { z } from "zod";
import { placement } from "../placement.ts";

// One qBittorrent Web UI. Leave out the username and password when the Web
// UI lets this server in without them (Bypass authentication for clients on
// localhost or in a whitelisted subnet). Keep the password in .env.
const client = z.object({
  name: z.string().default("qBittorrent"),
  url: z.url(),
  username: z.string().optional(),
  password: z.string().optional(),
});

export const qbittorrentSchema = z.object({
  type: z.literal("qbittorrent"),
  ...placement("small"),
  // A download's name needs the tile's width, so the tile is small, wide or
  // large, never tall. While busy it grows to wide for one download and large
  // for more.
  size: z.enum(["small", "wide", "large"]).default("small"),
  busy: z.enum(["wide", "large", "auto", "none"]).default("auto"),
  // Seconds between checks.
  every: z.number().min(2).default(5),
  clients: z.array(client).min(1),
});

export type ClientStatus =
  | { ok: true; name: string; down: number; up: number; leeching: number; seeding: number }
  | { ok: false; name: string; error: string };

// One active download. `eta` is in seconds, or null when qBittorrent has no
// estimate, as for a stalled torrent.
export type Download = { name: string; client: string; progress: number; speed: number; eta: number | null };

// Speeds are bytes per second, summed across clients.
export type QbittorrentData = { clients: ClientStatus[]; down: number; up: number; active: Download[] };
