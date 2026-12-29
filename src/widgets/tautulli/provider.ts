import type { Asset, Provider } from "../provider.ts";
import type { WidgetOf } from "../schemas.ts";
import type { Stream, StreamMode, TautulliData } from "./schema.ts";

type Tautulli = WidgetOf<"tautulli">;

const LIBRARY_TTL = 15 * 60 * 1000;
// Posters kept in memory per widget, newest last.
const POSTER_CACHE = 24;
// Poster names a screen may ask for: those of current and recent streams.
const ALLOWED_POSTERS = 100;

type Session = {
  session_key?: string;
  media_type?: string;
  title?: string;
  grandparent_title?: string;
  original_title?: string;
  parent_media_index?: string | number;
  media_index?: string | number;
  year?: string | number;
  friendly_name?: string;
  user?: string;
  transcode_decision?: string;
  state?: string;
  progress_percent?: string | number;
  thumb?: string;
  grandparent_thumb?: string;
};

type Library = { section_type?: string; count?: string | number };

export const tautulliProvider: Provider<Tautulli> = {
  every: (widget) => widget.every * 1000,
  secret: ["key"],
  keys: [
    { path: "key", env: "TAUTULLI_KEY", label: "Tautulli API key", from: "In Tautulli, open Settings, Web Interface and copy the API key." },
  ],
  // Busy while anyone streams, and for 2 min after the last one stops.
  activity: {
    level: (_widget, data) => ((data as TautulliData).streams.length > 0 ? "active" : "quiet"),
    settle: 2 * 60_000,
    // One stream fills a wide tile; two or more want the large one.
    grow: (_widget, data) => ((data as TautulliData).streams.length === 1 ? "wide" : undefined),
  },
  // Nobody watching: a standby widget may have the tile.
  idle: (_widget, data) => (data as TautulliData).streams.length === 0,

  async fetch(widget, signal, memory): Promise<TautulliData> {
    const [activity, library] = await Promise.all([
      call<{ sessions?: Session[] }>(widget, "get_activity", signal),
      libraryCounts(widget, signal, memory).catch(() => null),
    ]);
    const posters = new Set<string>();
    const streams = (activity.sessions ?? []).map((session, i): Stream => {
      const thumb = session.media_type === "episode" ? session.grandparent_thumb || session.thumb : session.thumb;
      const poster = thumb ? Buffer.from(thumb).toString("base64url") : undefined;
      if (poster) posters.add(poster);
      return {
        id: session.session_key ?? String(i),
        title: (session.media_type === "episode" ? session.grandparent_title : session.title) || session.title || "Something",
        detail: detail(session),
        user: session.friendly_name || session.user || "Someone",
        mode: mode(session.transcode_decision),
        paused: session.state === "paused",
        progress: Math.min(1, Math.max(0, Number(session.progress_percent ?? 0) / 100)),
        poster,
        ...(session.media_type === "track" && { square: true as const }),
      };
    });
    // Only posters of what is playing, or played recently, may be fetched.
    const allowed = (memory.get("allowed posters") as Set<string> | undefined) ?? new Set<string>();
    for (const poster of posters) {
      allowed.delete(poster);
      allowed.add(poster);
    }
    while (allowed.size > ALLOWED_POSTERS) allowed.delete(allowed.values().next().value!);
    memory.set("allowed posters", allowed);
    return { streams, library };
  },

  async asset(widget, name, signal, memory): Promise<Asset | null> {
    const allowed = memory.get("allowed posters") as Set<string> | undefined;
    if (!allowed?.has(name)) return null;
    const cache = (memory.get("poster cache") as Map<string, Asset> | undefined) ?? new Map<string, Asset>();
    memory.set("poster cache", cache);
    const hit = cache.get(name);
    if (hit) return hit;

    const img = Buffer.from(name, "base64url").toString();
    // Tautulli fits the image inside this box and keeps its shape, so a movie
    // poster arrives at 240 by 360 and a square cover at 360 by 360.
    const url = endpoint(widget, "pms_image_proxy", { img, width: "360", height: "360", fallback: "poster" });
    const response = await fetch(url, { signal });
    const type = response.headers.get("content-type") ?? "";
    if (!response.ok || !type.startsWith("image/")) return null;
    const asset = { body: new Uint8Array(await response.arrayBuffer()), type };
    cache.set(name, asset);
    while (cache.size > POSTER_CACHE) cache.delete(cache.keys().next().value!);
    return asset;
  },
};

function detail(session: Session): string | undefined {
  if (session.media_type === "episode" && session.parent_media_index !== undefined && session.media_index !== undefined) {
    return `S${session.parent_media_index} E${session.media_index}`;
  }
  if (session.media_type === "movie" && session.year) return String(session.year);
  if (session.media_type === "track") return session.original_title || session.grandparent_title || undefined;
  return undefined;
}

function mode(decision: string | undefined): StreamMode {
  if (decision === "transcode") return "Transcode";
  if (decision === "copy") return "Direct stream";
  return "Direct play";
}

async function libraryCounts(widget: Tautulli, signal: AbortSignal, memory: Map<string, unknown>) {
  const cached = memory.get("library") as { at: number; value: { movies: number; shows: number } } | undefined;
  if (cached && Date.now() - cached.at < LIBRARY_TTL) return cached.value;
  const libraries = await call<Library[]>(widget, "get_libraries", signal);
  const sum = (type: string) => libraries.filter((l) => l.section_type === type).reduce((n, l) => n + Number(l.count ?? 0), 0);
  const value = { movies: sum("movie"), shows: sum("show") };
  memory.set("library", { at: Date.now(), value });
  return value;
}

function endpoint(widget: Tautulli, cmd: string, params: Record<string, string> = {}): URL {
  const url = new URL("api/v2", widget.url.endsWith("/") ? widget.url : `${widget.url}/`);
  url.search = new URLSearchParams({ apikey: widget.key, cmd, ...params }).toString();
  return url;
}

// Tautulli answers 200 with { response: { result: "error", message } } for a
// bad key or command, and puts the payload in response.data.
async function call<T>(widget: Tautulli, cmd: string, signal: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(endpoint(widget, cmd), { headers: { accept: "application/json" }, signal });
  } catch (error) {
    if (signal.aborted) throw new Error("No answer in time");
    const code = (error as { cause?: { code?: string } }).cause?.code;
    throw new Error(code === "ECONNREFUSED" ? "Refused the connection" : code === "ENOTFOUND" ? "Name not found" : "Can't reach Tautulli");
  }
  if (response.status === 401) throw new Error("API key refused");
  if (!response.ok) throw new Error(`Answered ${response.status}`);
  const body = (await response.json()) as { response?: { result?: string; message?: string; data?: T } };
  if (body.response?.result !== "success") {
    const message = body.response?.message ?? "Tautulli refused the request";
    throw new Error(/api ?key/i.test(message) ? "API key refused" : message);
  }
  return body.response.data as T;
}
