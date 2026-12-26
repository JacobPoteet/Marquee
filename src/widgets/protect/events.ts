import type { Level } from "../provider.ts";
import type { CameraEvent, EventKind, ProtectData } from "./schema.ts";

// What Protect's event socket says, kept for half an hour: rings, motion and
// smart detections, each with its camera and when it began and ended. Protect
// sends an `add` as an event begins and an `update` when it ends or learns
// more, such as that the motion was a person.

export type Motion = "smart" | "all" | "off";

type Stored = { camera: string; type: string; kinds: string[]; start: number; end: number | null };

type Frame = {
  type?: unknown;
  item?: { id?: unknown; modelKey?: unknown; type?: unknown; start?: unknown; end?: unknown; device?: unknown; smartDetectTypes?: unknown };
};

// A ring keeps the tile on alert this long.
export const RING_MS = 2 * 60_000;
// A detection keeps the tile busy this long after it ends.
export const AFTER_MS = 60_000;
// An event with no end is taken as over after this long, in case the end
// was lost with a dropped connection.
const OPEN_MS = 10 * 60_000;
const KEEP_MS = 30 * 60_000;
const KEEP_COUNT = 200;
// Rings are few, and the daily page looks back over the whole night.
const KEEP_RINGS_MS = 24 * 60 * 60_000;
const KEEP_RINGS = 100;

const SMART: Record<string, EventKind> = {
  person: "person",
  face: "person",
  vehicle: "vehicle",
  licensePlate: "vehicle",
  animal: "animal",
  package: "package",
};

export class Feed {
  #events = new Map<string, Stored>();
  // Each ring by its event id: its camera and when.
  #rings = new Map<string, { camera: string; at: number }>();
  connected = false;

  // Takes one message. True when it begins something that counts under
  // `motion`, so the tile should look again now rather than at its next check.
  take(text: string, motion: Motion, now: number): boolean {
    let frame: Frame;
    try {
      frame = JSON.parse(text) as Frame;
    } catch {
      return false;
    }
    const item = frame.item;
    if (!item || item.modelKey !== "event" || typeof item.id !== "string") return false;
    const known = this.#events.get(item.id);
    if (frame.type === "remove") {
      this.#events.delete(item.id);
      return false;
    }
    const next: Stored = known ? { ...known } : { camera: "", type: "", kinds: [], start: now, end: null };
    if (typeof item.device === "string") next.camera = item.device;
    if (typeof item.type === "string") next.type = item.type;
    if (Array.isArray(item.smartDetectTypes)) next.kinds = item.smartDetectTypes.filter((k): k is string => typeof k === "string");
    if (typeof item.start === "number") next.start = millis(item.start);
    if (typeof item.end === "number") next.end = millis(item.end);
    else if (item.end === null) next.end = null;
    if (!next.camera) return false;
    this.#events.set(item.id, next);
    if (next.type === "ring") this.#rings.set(item.id, { camera: next.camera, at: next.start });
    this.#prune(now);
    const kind = kindOf(next, motion);
    return kind !== null && kind !== (known ? kindOf(known, motion) : null) && next.end === null;
  }

  // Each camera's latest event that counts under `motion`.
  latest(motion: Motion, now: number): Map<string, CameraEvent> {
    this.#prune(now);
    const latest = new Map<string, { start: number; event: CameraEvent }>();
    for (const stored of this.#events.values()) {
      const kind = kindOf(stored, motion);
      if (!kind) continue;
      const seen = latest.get(stored.camera);
      if (seen && seen.start >= stored.start) continue;
      const event: CameraEvent = { kind, start: new Date(stored.start).toISOString() };
      if (stored.end !== null) event.end = new Date(stored.end).toISOString();
      latest.set(stored.camera, { start: stored.start, event });
    }
    return new Map([...latest].map(([camera, { event }]) => [camera, event]));
  }

  // The rings between two times, oldest first.
  rings(since: number, until: number): { camera: string; at: number }[] {
    return [...this.#rings.values()].filter(({ at }) => at >= since && at < until).sort((a, b) => a.at - b.at);
  }

  #prune(now: number): void {
    for (const [id, { at }] of this.#rings) if (now - at > KEEP_RINGS_MS || this.#rings.size > KEEP_RINGS) this.#rings.delete(id);
    for (const [id, stored] of this.#events) {
      if (now - (stored.end ?? stored.start) > KEEP_MS) this.#events.delete(id);
    }
    while (this.#events.size > KEEP_COUNT) this.#events.delete(this.#events.keys().next().value!);
  }
}

// What an event was, or null when it does not count under `motion`.
export function kindOf(event: { type: string; kinds: string[] }, motion: Motion): EventKind | null {
  if (event.type === "ring") return "ring";
  if (motion === "off") return null;
  if (event.type === "smartDetectZone" || event.type === "smartDetectLine") {
    const kind = event.kinds.map((k) => SMART[k]).find((k) => k !== undefined);
    if (kind) return kind;
    return motion === "all" ? "motion" : null;
  }
  if (event.type === "motion" && motion === "all") return "motion";
  return null;
}

// Whether an event still holds the tile's attention.
export function live(event: CameraEvent, now: number): boolean {
  const start = Date.parse(event.start);
  if (event.kind === "ring") return now - start < RING_MS;
  if (event.end === undefined) return now - start < OPEN_MS;
  return now - Date.parse(event.end) < AFTER_MS;
}

// alert for two minutes after a ring, active while a detection lasts and a
// minute after, quiet otherwise.
export function level(data: ProtectData, now: number): Level {
  let level: Level = "quiet";
  for (const camera of data.cameras) {
    if (!camera.event || !live(camera.event, now)) continue;
    if (camera.event.kind === "ring") return "alert";
    level = "active";
  }
  return level;
}

// Protect counts in milliseconds; take seconds too, in case.
function millis(time: number): number {
  return time < 1e12 ? time * 1000 : time;
}
