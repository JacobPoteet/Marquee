import { z } from "zod";
import { placement } from "../placement.ts";

// Plex, read through Tautulli: Tautulli's address and its API key (Settings,
// Web Interface, API). Marquee never calls Plex itself. `link` is where a
// click on the tile goes, such as https://app.plex.tv; it defaults to Tautulli.
export const tautulliSchema = z.object({
  type: z.literal("tautulli"),
  ...placement("tall"),
  title: z.string().default("Plex"),
  url: z.url(),
  key: z.string().min(1),
  link: z.url().optional(),
  // Seconds between checks of what is playing.
  every: z.number().min(5).default(10),
});

// How a stream reaches its player.
export type StreamMode = "Direct play" | "Direct stream" | "Transcode";

export type Stream = {
  id: string;
  title: string;
  // "S2 E4" for an episode, the year for a movie, the artist for a track.
  detail?: string;
  user: string;
  mode: StreamMode;
  paused: boolean;
  // 0 to 1.
  progress: number;
  // An asset name for /api/widgets/<id>/assets/<name>.
  poster?: string;
  // True for a track (an audiobook or music), whose cover is square rather
  // than a 2:3 movie poster.
  square?: true;
};

export type TautulliData = {
  streams: Stream[];
  // What is ready to watch, from Tautulli's library list. Null when the list
  // could not be read; the tile then says only that nothing is playing.
  library: { movies: number; shows: number } | null;
};
