import http from "node:http";
import https from "node:https";
import type { Asset, Provider } from "../provider.ts";
import type { WidgetOf } from "../schemas.ts";
import { Feed, level, live } from "./events.ts";
import type { Camera, ProtectData } from "./schema.ts";
import { openSocket } from "./socket.ts";

type Protect = WidgetOf<"protect">;

type RawCamera = { id?: unknown; name?: unknown; state?: unknown; featureFlags?: { supportFullHdSnapshot?: unknown } };
// A camera's latest snapshot, and the one before, which a screen that has
// not caught up may still ask for.
type Shot = { name: string; at: number; asset: Asset; prior?: { name: string; asset: Asset } };

// While a camera's event holds the tile, its snapshot refreshes this often.
export const FAST_MS = 4_000;
// The event socket tries again after this, doubling to a minute.
const RETRY_MS = 2_000;
const RETRY_MAX_MS = 60_000;

export const protectProvider: Provider<Protect> = {
  every: (widget) => widget.every * 1000,
  next: (widget, data) => ((data as ProtectData).cameras.some((c) => c.event && live(c.event, Date.now())) ? FAST_MS : widget.every * 1000),
  secret: ["key"],
  keys: [
    { path: "key", env: "PROTECT_KEY", label: "UniFi API key", from: "In UniFi OS, open Settings, Control Plane, Integrations and make an API key." },
  ],
  // An alert for two minutes after the doorbell rings; busy while a camera
  // sees what `motion` counts, and a minute after.
  activity: {
    level: (_widget, data, now) => level(data as ProtectData, now),
    settle: 30_000,
  },
  // On a still wall the tile shows the next camera biggest, at its own size,
  // when there is more than one camera to show.
  spotlight: {
    has: (_widget, data) => (data as ProtectData).cameras.filter((c) => c.online && c.snapshot).length > 1,
    start: (_widget, memory) => memory.set("advance", true),
    inPlace: true,
  },

  recap(_widget, { since, until, data, memory }) {
    const names = new Map((data as ProtectData | undefined)?.cameras.map((c) => [c.id, c.name]));
    const rings = (memory.get("feed") as Feed | undefined)?.rings(since, until) ?? [];
    return rings.map(({ camera, at }) => ({ kind: "ring", camera: names.get(camera) ?? "The doorbell", at: new Date(at).toISOString() }));
  },

  listen(widget, { signal, memory, wake }) {
    const feed = new Feed();
    memory.set("feed", feed);
    const url = new URL("proxy/protect/integration/v1/subscribe/events", base(widget));
    let attempt = 0;
    const connect = () => {
      openSocket(url, {
        headers: { "x-api-key": widget.key },
        rejectUnauthorized: widget.verify_tls,
        signal,
        onOpen: () => {
          attempt = 0;
          feed.connected = true;
        },
        onMessage: (text) => {
          if (feed.take(text, widget.motion, Date.now())) wake();
        },
        onClose: () => {
          feed.connected = false;
          if (signal.aborted) return;
          const timer = setTimeout(connect, Math.min(RETRY_MAX_MS, RETRY_MS * 2 ** attempt++));
          timer.unref?.();
        },
      });
    };
    connect();
  },

  async fetch(widget, signal, memory): Promise<ProtectData> {
    const answer = await call(widget, "v1/cameras", signal);
    if (answer.status === 401 || answer.status === 403) throw new Error("The console refused the API key: make one in UniFi OS under Settings, Control Plane, Integrations");
    if (answer.status === 404) throw new Error("No Integration API at this address: give the console's address and update Protect");
    if (answer.status < 200 || answer.status >= 300) throw new Error(`Answered ${answer.status}`);
    let raw: unknown;
    try {
      raw = JSON.parse(answer.body.toString("utf8"));
    } catch {
      throw new Error("Answered with something other than JSON");
    }
    const now = Date.now();
    const feed = memory.get("feed") as Feed | undefined;
    const events = feed?.latest(widget.motion, now) ?? new Map();
    const shots = (memory.get("shots") as Map<string, Shot> | undefined) ?? new Map<string, Shot>();
    memory.set("shots", shots);

    const list = Array.isArray(raw) ? (raw as RawCamera[]) : [];
    const cameras = choose(list, widget);
    // Protect refuses a full HD snapshot from a camera that cannot take one.
    const hd = new Set(list.filter((c) => c.featureFlags?.supportFullHdSnapshot === true).map((c) => c.id));
    await Promise.all(
      cameras.map(async (camera) => {
        if (!camera.online) return;
        const shot = shots.get(camera.id);
        const event = events.get(camera.id);
        const wait = event && live(event, now) ? FAST_MS : widget.every * 1000;
        // A second early, so a check that runs a touch fast still refreshes.
        if (shot && now - shot.at < wait - 1000) return;
        const fresh = await snapshot(widget, camera.id, hd.has(camera.id), signal).catch(() => null);
        if (fresh) shots.set(camera.id, { name: `${camera.id}-${now}.jpg`, at: now, asset: fresh, ...(shot && { prior: { name: shot.name, asset: shot.asset } }) });
      }),
    );
    // Snapshots of cameras gone from the list are dropped with the camera.
    const keep = new Set(cameras.map((c) => c.id));
    for (const id of shots.keys()) if (!keep.has(id)) shots.delete(id);

    const shown: Camera[] = cameras.map((camera) => {
      const event = events.get(camera.id);
      return { ...camera, snapshot: shots.get(camera.id)?.name ?? null, ...(event && { event }) };
    });
    return { cameras: shown, featured: feature(shown, memory, now) };
  },

  async asset(_widget, name, _signal, memory): Promise<Asset | null> {
    for (const shot of (memory.get("shots") as Map<string, Shot> | undefined)?.values() ?? []) {
      if (shot.name === name) return shot.asset;
      if (shot.prior?.name === name) return shot.prior.asset;
    }
    return null;
  },
};

// The cameras to show: those named in `cameras`, in that order, or else every
// camera by name; without the ones in `hide`.
export function choose(raw: RawCamera[], widget: Pick<Protect, "cameras" | "hide">): Omit<Camera, "snapshot">[] {
  const all = raw
    .filter((c): c is { id: string; name?: unknown; state?: unknown } => typeof c.id === "string" && /^[\w-]+$/.test(c.id))
    .map((c) => ({ id: c.id, name: typeof c.name === "string" && c.name ? c.name : "Camera", online: c.state === "CONNECTED" }));
  const fold = (name: string) => name.trim().toLowerCase();
  const hidden = new Set(widget.hide.map(fold));
  const kept = all.filter((c) => !hidden.has(fold(c.name)));
  if (!widget.cameras) return kept.sort((a, b) => a.name.localeCompare(b.name));
  return widget.cameras.flatMap((name) => kept.filter((c) => fold(c.name) === fold(name)));
}

// The camera to show biggest: the freshest live event's, else the one a
// spotlight moved to, else the first that shows a picture.
function feature(cameras: Camera[], memory: Map<string, unknown>, now: number): string | null {
  const busy = cameras
    .filter((c) => c.event && live(c.event, now))
    .sort((a, b) => Number(b.event!.kind === "ring") - Number(a.event!.kind === "ring") || Date.parse(b.event!.start) - Date.parse(a.event!.start));
  if (busy[0]) return busy[0].id;
  const showing = cameras.filter((c) => c.online && c.snapshot);
  if (showing.length === 0) return cameras[0]?.id ?? null;
  let current = memory.get("featured") as string | undefined;
  let at = showing.findIndex((c) => c.id === current);
  if (memory.get("advance")) {
    memory.delete("advance");
    at = (at + 1) % showing.length;
  }
  current = showing[Math.max(0, at)]!.id;
  memory.set("featured", current);
  return current;
}

function base(widget: Protect): string {
  return widget.url.endsWith("/") ? widget.url : `${widget.url}/`;
}

async function snapshot(widget: Protect, id: string, hd: boolean, signal: AbortSignal): Promise<Asset | null> {
  const answer = await call(widget, `v1/cameras/${id}/snapshot${hd ? "?highQuality=true" : ""}`, signal);
  if (answer.status !== 200 || answer.body.length === 0) return null;
  const type = answer.type.startsWith("image/") ? answer.type : "image/jpeg";
  return { body: new Uint8Array(answer.body), type };
}

type Answer = { status: number; type: string; body: Buffer };

// node:https rather than fetch, so the console's self-signed certificate can
// be allowed for this one request without turning checks off for the process.
function call(widget: Protect, path: string, signal: AbortSignal): Promise<Answer> {
  const url = new URL(`proxy/protect/integration/${path}`, base(widget));
  const client = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const request = client.request(
      url,
      { method: "GET", signal, rejectUnauthorized: widget.verify_tls, headers: { "x-api-key": widget.key, accept: "application/json, image/jpeg" } },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => resolve({ status: response.statusCode ?? 0, type: response.headers["content-type"] ?? "", body: Buffer.concat(chunks) }));
        response.on("error", reject);
      },
    );
    request.on("error", (error: Error & { code?: string }) => {
      if (signal.aborted) return reject(new Error("No answer in time"));
      const reason: Record<string, string> = {
        ECONNREFUSED: "Refused the connection",
        ENOTFOUND: "Name not found",
        DEPTH_ZERO_SELF_SIGNED_CERT: "Self-signed certificate; set verify_tls: false",
        SELF_SIGNED_CERT_IN_CHAIN: "Self-signed certificate; set verify_tls: false",
        UNABLE_TO_VERIFY_LEAF_SIGNATURE: "Certificate not trusted; set verify_tls: false",
      };
      reject(new Error(reason[error.code ?? ""] ?? "Can't reach the console"));
    });
    request.end();
  });
}
