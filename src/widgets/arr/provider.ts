import type { Recap } from "../../shared/daily.ts";
import type { Provider } from "../provider.ts";
import type { WidgetOf } from "../schemas.ts";
import { ADDED_MS, type AppResult, type ArrData, type Upcoming } from "./schema.ts";

type Arr = WidgetOf<"arr">;
type App = { url: string; key: string };

// The series and movie lists run to megabytes, so their counts are kept for
// this long between reads.
const LIBRARY_TTL = 15 * 60 * 1000;
const UPCOMING_LIMIT = 8;
const ADDED_LIMIT = 6;

const justAdded = (data: unknown, now: number) => ((data as ArrData).added ?? []).filter((a) => now - Date.parse(a.at) < ADDED_MS);

export const arrProvider: Provider<Arr> = {
  every: (widget) => widget.every * 1000,
  secret: ["sonarr.key", "radarr.key", "prowlarr.key"],
  keys: [
    { path: "sonarr.key", env: "SONARR_KEY", label: "Sonarr API key", from: "In Sonarr, open Settings, General and copy the API Key.", failed: (data) => failedApp((data as ArrData).sonarr) },
    { path: "radarr.key", env: "RADARR_KEY", label: "Radarr API key", from: "In Radarr, open Settings, General and copy the API Key.", failed: (data) => failedApp((data as ArrData).radarr) },
    { path: "prowlarr.key", env: "PROWLARR_KEY", label: "Prowlarr API key", from: "In Prowlarr, open Settings, General and copy the API Key.", failed: (data) => failedApp((data as ArrData).prowlarr) },
  ],
  // Busy for 30 min after Sonarr or Radarr imports something. On standby that
  // is news instead: one turn at the front of the line.
  activity: {
    level: (widget, data, now) => (widget.show !== "standby" && justAdded(data, now).length > 0 ? "active" : "quiet"),
  },
  news: (_widget, data, now) => justAdded(data, now).map((a) => ({ key: `${a.title} ${a.at}` })),
  // On a still wall, a large tile shows what Sonarr and Radarr have coming.
  spotlight: { has: (_widget, data) => (data as ArrData).upcoming.length > 0 },
  async recap(widget, { since, until, signal }) {
    const from = new Date(since);
    const [episodes, films] = await Promise.all([
      widget.sonarr ? sonarrImports(widget.sonarr, signal, from).catch(() => []) : [],
      widget.radarr ? radarrImports(widget.radarr, signal, from).catch(() => []) : [],
    ]);
    const titles = new Map<string, Extract<Recap, { kind: "added" }>>();
    for (const { app, title, at } of [...episodes, ...films]) {
      if (Date.parse(at) >= until) continue;
      const key = `${app} ${title}`;
      const known = titles.get(key);
      if (known) known.count += 1;
      else titles.set(key, { kind: "added", title, app, count: 1 });
    }
    return [...titles.values()];
  },
  async fetch(widget, signal, memory): Promise<ArrData> {
    const now = new Date();
    const end = new Date(now.getTime() + widget.days * 86_400_000);
    const since = new Date(now.getTime() - ADDED_MS);
    const [sonarr, radarr, prowlarr, shows, films, episodes, movies] = await Promise.all([
      widget.sonarr && settle(() => sonarrCounts(widget.sonarr!, signal, memory)),
      widget.radarr && settle(() => radarrCounts(widget.radarr!, signal, memory)),
      widget.prowlarr && settle(() => prowlarrStats(widget.prowlarr!, signal, now)),
      widget.sonarr && sonarrCalendar(widget.sonarr, signal, now, end).catch(() => []),
      widget.radarr && radarrCalendar(widget.radarr, signal, now, end).catch(() => []),
      widget.sonarr && sonarrImports(widget.sonarr, signal, since).catch(() => []),
      widget.radarr && radarrImports(widget.radarr, signal, since).catch(() => []),
    ]);

    const results = [sonarr, radarr, prowlarr].filter((r) => r !== undefined);
    if (results.length > 0 && results.every((r) => !r.ok)) {
      throw new Error(results.map((r) => (r.ok ? "" : r.error)).find(Boolean));
    }

    const upcoming = [...(shows || []), ...(films || [])].sort((a, b) => a.at.localeCompare(b.at)).slice(0, UPCOMING_LIMIT);
    const added = [...(episodes || []), ...(movies || [])].sort((a, b) => b.at.localeCompare(a.at)).slice(0, ADDED_LIMIT);
    return { sonarr, radarr, prowlarr, upcoming, added };
  },
};

const failedApp = (app: AppResult<unknown> | undefined): string | null => (app && !app.ok ? app.error : null);

async function settle<T>(run: () => Promise<T>): Promise<AppResult<T>> {
  try {
    return { ok: true, ...(await run()) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Request failed" };
  }
}

async function get<T>(app: App, path: string, signal: AbortSignal): Promise<T> {
  const url = new URL(path, app.url.endsWith("/") ? app.url : `${app.url}/`);
  let response: Response;
  try {
    response = await fetch(url, { headers: { "x-api-key": app.key, accept: "application/json" }, signal });
  } catch (error) {
    if (signal.aborted) throw new Error("No answer in time");
    const code = (error as { cause?: { code?: string } }).cause?.code;
    throw new Error(code === "ECONNREFUSED" ? "Refused the connection" : code === "ENOTFOUND" ? "Name not found" : "Can't reach it");
  }
  if (response.status === 401) throw new Error("API key refused");
  if (!response.ok) throw new Error(`Answered ${response.status}`);
  return (await response.json()) as T;
}

type Paged = { totalRecords?: number };
type QueueStatus = { totalCount?: number };

// Counts from a list, cached in memory for LIBRARY_TTL.
async function libraryCount(app: App, path: string, signal: AbortSignal, memory: Map<string, unknown>): Promise<number> {
  const key = `count ${path}`;
  const cached = memory.get(key) as { at: number; count: number } | undefined;
  if (cached && Date.now() - cached.at < LIBRARY_TTL) return cached.count;
  const list = await get<unknown[]>(app, path, signal);
  const count = Array.isArray(list) ? list.length : 0;
  memory.set(key, { at: Date.now(), count });
  return count;
}

async function sonarrCounts(app: App, signal: AbortSignal, memory: Map<string, unknown>) {
  const [series, missing, queue] = await Promise.all([
    libraryCount(app, "api/v3/series", signal, memory),
    get<Paged>(app, "api/v3/wanted/missing?pageSize=1&monitored=true", signal),
    get<QueueStatus>(app, "api/v3/queue/status", signal),
  ]);
  return { series, missing: missing.totalRecords ?? 0, queued: queue.totalCount ?? 0 };
}

async function radarrCounts(app: App, signal: AbortSignal, memory: Map<string, unknown>) {
  const [movies, missing, queue] = await Promise.all([
    libraryCount(app, "api/v3/movie", signal, memory),
    get<Paged>(app, "api/v3/wanted/missing?pageSize=1&monitored=true", signal),
    get<QueueStatus>(app, "api/v3/queue/status", signal),
  ]);
  return { movies, missing: missing.totalRecords ?? 0, queued: queue.totalCount ?? 0 };
}

type IndexerStats = { indexers?: Array<{ numberOfGrabs?: number; numberOfQueries?: number; numberOfFailedQueries?: number; numberOfFailedGrabs?: number }> };

// Grabs and searches since midnight on the server's clock.
async function prowlarrStats(app: App, signal: AbortSignal, now: Date) {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const stats = await get<IndexerStats>(app, `api/v1/indexerstats?startDate=${midnight.toISOString()}&endDate=${now.toISOString()}`, signal);
  const sum = (pick: (i: NonNullable<IndexerStats["indexers"]>[number]) => number | undefined) =>
    (stats.indexers ?? []).reduce((total, indexer) => total + (pick(indexer) ?? 0), 0);
  return {
    grabs: sum((i) => i.numberOfGrabs),
    queries: sum((i) => i.numberOfQueries),
    failures: sum((i) => (i.numberOfFailedQueries ?? 0) + (i.numberOfFailedGrabs ?? 0)),
  };
}

type Episode = { seasonNumber: number; episodeNumber: number; title?: string; airDateUtc?: string; hasFile?: boolean; series?: { title?: string } };

async function sonarrCalendar(app: App, signal: AbortSignal, start: Date, end: Date): Promise<Upcoming[]> {
  const episodes = await get<Episode[]>(app, `api/v3/calendar?start=${start.toISOString()}&end=${end.toISOString()}&includeSeries=true`, signal);
  return episodes
    .filter((e) => !e.hasFile && e.airDateUtc && e.series?.title)
    .map((e) => ({ app: "sonarr", title: e.series!.title!, detail: `S${e.seasonNumber} E${e.episodeNumber}`, at: e.airDateUtc! }));
}

type Movie = { title?: string; hasFile?: boolean; inCinemas?: string; digitalRelease?: string; physicalRelease?: string };

// A movie shows on the first of its releases that falls inside the window.
async function radarrCalendar(app: App, signal: AbortSignal, start: Date, end: Date): Promise<Upcoming[]> {
  const movies = await get<Movie[]>(app, `api/v3/calendar?start=${start.toISOString()}&end=${end.toISOString()}`, signal);
  const inWindow = (at: string | undefined) => at !== undefined && at >= start.toISOString() && at <= end.toISOString();
  const kinds = [
    ["digitalRelease", "Digital release"],
    ["physicalRelease", "Disc release"],
    ["inCinemas", "In cinemas"],
  ] as const;
  return movies.flatMap((movie): Upcoming[] => {
    if (movie.hasFile || !movie.title) return [];
    const hits = kinds.filter(([field]) => inWindow(movie[field])).sort(([a], [b]) => movie[a]!.localeCompare(movie[b]!));
    const first = hits[0];
    return first ? [{ app: "radarr", title: movie.title, detail: first[1], at: movie[first[0]]! }] : [];
  });
}

// History event 3 is "download folder imported" in both Sonarr and Radarr.
const IMPORTED = 3;

type EpisodeImport = { date?: string; episodeId?: number; series?: { title?: string }; episode?: { seasonNumber: number; episodeNumber: number } };

async function sonarrImports(app: App, signal: AbortSignal, since: Date): Promise<Upcoming[]> {
  const records = await get<EpisodeImport[]>(app, `api/v3/history/since?date=${since.toISOString()}&eventType=${IMPORTED}&includeSeries=true&includeEpisode=true`, signal);
  const seen = new Set<string>();
  return records.flatMap((r): Upcoming[] => {
    if (!r.date || !r.series?.title || !r.episode) return [];
    const detail = `S${r.episode.seasonNumber} E${r.episode.episodeNumber}`;
    const key = `${r.series.title} ${detail}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ app: "sonarr", title: r.series.title, detail, at: r.date }];
  });
}

type MovieImport = { date?: string; movie?: { title?: string; year?: number } };

async function radarrImports(app: App, signal: AbortSignal, since: Date): Promise<Upcoming[]> {
  const records = await get<MovieImport[]>(app, `api/v3/history/since?date=${since.toISOString()}&eventType=${IMPORTED}&includeMovie=true`, signal);
  const seen = new Set<string>();
  return records.flatMap((r): Upcoming[] => {
    if (!r.date || !r.movie?.title || seen.has(r.movie.title)) return [];
    seen.add(r.movie.title);
    return [{ app: "radarr", title: r.movie.title, detail: r.movie.year ? String(r.movie.year) : "Movie", at: r.date }];
  });
}
