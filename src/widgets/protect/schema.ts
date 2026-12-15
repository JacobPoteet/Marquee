import { z } from "zod";
import { placement } from "../placement.ts";

// UniFi Protect cameras, straight from the console through Protect's
// Integration API. `url` is the console's address, such as https://unifi.local,
// and `key` an API key made in UniFi OS under Settings, Control Plane,
// Integrations (keep it in .env). Snapshots refresh every `every` seconds,
// and faster while something happens. Rings and detections arrive the moment
// Protect sees them.
export const protectSchema = z.object({
  type: z.literal("protect"),
  ...placement("large"),
  // Camera pictures are wide, and a wide or tall tile crops them, so the tile
  // is square: large with every camera and what they saw lately, or small.
  // A large tile still gives way to small when a busy neighbour needs room.
  size: z.enum(["small", "large"]).default("large"),
  busy: z.enum(["large", "auto", "none"]).default("auto"),
  url: z.url(),
  key: z.string().min(1),
  // Camera names to show, in this order. Leave out to show every camera.
  cameras: z.array(z.string()).optional(),
  // Camera names to leave out.
  hide: z.array(z.string()).default([]),
  // What grows the tile. smart: people, vehicles, animals and packages, as
  // Protect's smart detection finds them. all: any motion. off: only a
  // doorbell ring. A ring always raises an alert.
  motion: z.enum(["smart", "all", "off"]).default("smart"),
  // A console's certificate is self-signed out of the box; it is checked only
  // when this is true.
  verify_tls: z.boolean().default(false),
  // Seconds between snapshots while nothing happens.
  every: z.number().min(5).default(30),
});

export type EventKind = "ring" | "person" | "vehicle" | "animal" | "package" | "motion";

export type CameraEvent = {
  kind: EventKind;
  // ISO times. `end` is missing while Protect still sees it.
  start: string;
  end?: string;
};

export type Camera = {
  id: string;
  name: string;
  online: boolean;
  // The asset name of its latest snapshot, or null before the first one.
  snapshot: string | null;
  // The camera's latest event that counts under `motion`, from the last half hour.
  event?: CameraEvent;
};

// One ring or detection, newest first in the tile's list.
export type Seen = CameraEvent & { camera: string };

export type ProtectData = {
  cameras: Camera[];
  // What the cameras saw in the last half hour, newest first.
  recent: Seen[];
  // The camera to show biggest: the one with the freshest event, or the one
  // a spotlight picked, or the first.
  featured: string | null;
};
