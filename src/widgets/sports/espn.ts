import { leagueOf, type Game, type GameState, type Side, type Team } from "./schema.ts";

// ESPN's public site API, which needs no key: one scoreboard per league for
// today's games, and a team's own page for its next game and its schedule
// for the last result. Only the fields the tile shows are kept.

const BASE = "https://site.api.espn.com/apis/site/v2/sports";

type Logo = { href?: string; rel?: string[] };
type RawTeam = { id?: string; abbreviation?: string; displayName?: string; shortDisplayName?: string; logo?: string; logos?: Logo[] };
type RawCompetitor = {
  homeAway?: string;
  winner?: boolean;
  score?: string | { displayValue?: string; value?: number };
  team?: RawTeam;
  records?: Array<{ type?: string; summary?: string }>;
  record?: Array<{ type?: string; displayValue?: string; summary?: string }>;
};
type RawStatus = { type?: { state?: string; shortDetail?: string; detail?: string; completed?: boolean } };
type RawBroadcast = { names?: string[]; media?: { shortName?: string }; market?: string | { type?: string } };
export type RawEvent = {
  id?: string;
  date?: string;
  competitions?: Array<{ date?: string; status?: RawStatus; competitors?: RawCompetitor[]; broadcasts?: RawBroadcast[] }>;
  status?: RawStatus;
};

export type Found = { game: Game; logos: Record<string, string> };

// A tracked team is matched by ESPN abbreviation, any case, or ESPN team id.
const matches = (team: Team, raw: RawTeam | undefined) =>
  raw !== undefined && (raw.abbreviation?.toUpperCase() === team.team.toUpperCase() || raw.id === team.team);

// The game as the tile shows it, or null when ESPN left out what it needs.
// `league` is the config's league key; logos are handed out by asset name.
export function toGame(event: RawEvent, league: string, tracked: readonly Team[]): Found | null {
  const competition = event.competitions?.[0];
  const status = competition?.status ?? event.status;
  const state = status?.type?.state;
  const competitors = competition?.competitors ?? [];
  const away = competitors.find((c) => c.homeAway === "away");
  const home = competitors.find((c) => c.homeAway === "home");
  const start = competition?.date ?? event.date;
  if (!event.id || !start || !away?.team || !home?.team || (state !== "pre" && state !== "in" && state !== "post")) return null;
  const logos: Record<string, string> = {};
  const side = (raw: RawCompetitor): Side => {
    const team = raw.team!;
    const abbr = team.abbreviation ?? "?";
    const url = logoUrl(team, league);
    const name = `${league}-${(team.id ?? abbr).toLowerCase()}`;
    if (url) logos[name] = url;
    const label = tracked.find((t) => t.league === league && matches(t, team))?.label;
    return {
      abbr,
      name: label ?? team.shortDisplayName ?? team.displayName ?? abbr,
      score: state === "pre" ? null : scoreOf(raw.score),
      logo: url ? name : null,
      record: raw.records?.find((r) => r.type === "total" || r.type === "ytd")?.summary ?? raw.records?.[0]?.summary ?? null,
      winner: raw.winner === true,
      tracked: tracked.some((t) => t.league === league && matches(t, team)),
    };
  };
  return {
    game: {
      id: event.id,
      league,
      start: new Date(start).toISOString(),
      state: state as GameState,
      detail: status?.type?.shortDetail ?? status?.type?.detail ?? "",
      away: side(away),
      home: side(home),
      broadcast: broadcastOf(competition?.broadcasts),
    },
    logos,
  };
}

function scoreOf(score: RawCompetitor["score"]): string | null {
  if (score === undefined || score === null) return null;
  if (typeof score === "string") return score;
  return score.displayValue ?? (score.value === undefined ? null : String(score.value));
}

function broadcastOf(broadcasts: RawBroadcast[] | undefined): string | null {
  const first = broadcasts?.[0];
  return first?.names?.[0] ?? first?.media?.shortName ?? null;
}

// The scoreboard's own logo, else the first full one, else ESPN's usual path
// for the pro leagues, which name logos by abbreviation.
function logoUrl(team: RawTeam, league: string): string | null {
  if (team.logo) return team.logo;
  const full = team.logos?.find((logo) => logo.rel?.includes("default")) ?? team.logos?.[0];
  if (full?.href) return full.href;
  const pro = ["nfl", "nba", "wnba", "mlb", "nhl"];
  return pro.includes(league) && team.abbreviation ? `https://a.espncdn.com/i/teamlogos/${league}/500/${team.abbreviation.toLowerCase()}.png` : null;
}

async function getJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal, headers: { accept: "application/json" } });
  if (!response.ok) throw new Error(`ESPN answered ${response.status}`);
  return (await response.json()) as T;
}

const pathOf = (league: string) => {
  const found = leagueOf(league);
  if (!found) throw new Error(`Unknown league ${league}`);
  return found;
};

// Today's games in one league, as ESPN's day runs, that a tracked team plays.
export async function scoreboard(league: string, tracked: readonly Team[], signal: AbortSignal): Promise<Found[]> {
  const { path, groups } = pathOf(league);
  const query = new URLSearchParams({ limit: "300", ...(groups && { groups }) });
  const body = await getJson<{ events?: RawEvent[] }>(`${BASE}/${path}/scoreboard?${query}`, signal);
  return (body.events ?? []).flatMap((event) => {
    const found = toGame(event, league, tracked);
    return found && (found.game.away.tracked || found.game.home.tracked) ? [found] : [];
  });
}

// One team's next game (or the one on now) and its last result.
export async function teamGames(team: Team, tracked: readonly Team[], signal: AbortSignal): Promise<Found[]> {
  const { path } = pathOf(team.league);
  const id = encodeURIComponent(team.team.toLowerCase());
  const [page, schedule] = await Promise.all([
    getJson<{ team?: { nextEvent?: RawEvent[] } }>(`${BASE}/${path}/teams/${id}`, signal),
    getJson<{ events?: RawEvent[] }>(`${BASE}/${path}/teams/${id}/schedule`, signal).catch(() => ({ events: [] as RawEvent[] })),
  ]);
  const next = (page.team?.nextEvent ?? []).flatMap((event) => toGame(event, team.league, tracked) ?? []);
  const finals = (schedule.events ?? []).flatMap((event) => toGame(event, team.league, tracked) ?? []).filter((found) => found.game.state === "post");
  const last = finals.sort((a, b) => Date.parse(b.game.start) - Date.parse(a.game.start))[0];
  return [...next, ...(last ? [last] : [])];
}

// The team's display name and abbreviation, to check a team before it is
// added from the wall. Throws when ESPN does not know it.
export async function lookupTeam(team: Team, signal: AbortSignal): Promise<{ abbr: string; name: string }> {
  const { path } = pathOf(team.league);
  const body = await getJson<{ team?: RawTeam }>(`${BASE}/${path}/teams/${encodeURIComponent(team.team.toLowerCase())}`, signal).catch(() => {
    throw new Error(`ESPN has no ${team.team} in ${team.league}`);
  });
  if (!body.team?.abbreviation) throw new Error(`ESPN has no ${team.team} in ${team.league}`);
  return { abbr: body.team.abbreviation, name: body.team.displayName ?? body.team.abbreviation };
}
