import type { Level, Provider } from "../provider.ts";
import type { WidgetOf } from "../schemas.ts";
import { scoreboard, teamGames, type Found } from "./espn.ts";
import type { Game, SportsData } from "./schema.ts";

type Sports = WidgetOf<"sports">;

const MIN = 60_000;
// While a game is on, the score is checked this often.
const LIVE = 20_000;
// Close to a start, often enough to catch the first whistle.
const SOON = MIN;
// A final score changes nothing more, but its window still has to end.
const AFTER = 5 * MIN;
// With nothing near, ESPN is asked again this often.
const IDLE = 15 * MIN;
// A team's next game and last result change slowly.
const TEAMS = 3 * 60 * MIN;
// A final first seen after the game, as when Marquee starts late at night,
// counts as ending this long after its start, not when Marquee saw it.
const LENGTH = 3 * 60 * MIN;

type Kept = { at: number; found: Found[] };

export const sportsProvider: Provider<Sports> = {
  every: () => MIN,
  next: (widget, data) => {
    const now = Date.now();
    const games = (data as SportsData).games;
    if (games.some((game) => game.state === "in")) return LIVE;
    if (games.some((game) => game.state === "pre" && Date.parse(game.start) - now < (widget.before + 30) * MIN)) return SOON;
    if (games.some((game) => onNow(widget, game, now))) return AFTER;
    return IDLE;
  },
  async fetch(widget, signal, memory) {
    const now = Date.now();
    const leagues = [...new Set(widget.teams.map((team) => team.league))];
    const boards = await Promise.allSettled(leagues.map((league) => scoreboard(league, widget.teams, signal)));
    if (boards.every((board) => board.status === "rejected")) throw (boards[0] as PromiseRejectedResult).reason;
    const today = boards.flatMap((board) => (board.status === "fulfilled" ? board.value : []));
    const teams = await keptTeams(widget, memory, now, signal);

    const logos = (memory.get("logos") as Map<string, string> | undefined) ?? new Map<string, string>();
    memory.set("logos", logos);
    const byId = new Map<string, Game>();
    // The scoreboard is the fresher of the two, so it goes last and wins.
    for (const found of [...teams, ...today]) {
      byId.set(found.game.id, found.game);
      for (const [name, url] of Object.entries(found.logos)) logos.set(name, url);
    }
    return { games: pick([...byId.values()], widget, memory, now) } satisfies SportsData;
  },
  // Busy from `before` minutes ahead of a tracked game to `after` minutes past
  // its final, which brings a standby tile onto the wall.
  activity: {
    level: (widget, data, now): Level => ((data as SportsData).games.some((game) => onNow(widget, game, now)) ? "active" : "quiet"),
    // One game fits a wide tile; two or more on at once want the large one.
    grow: (widget, data) => ((data as SportsData).games.filter((game) => onNow(widget, game, Date.now())).length > 1 ? "large" : "wide"),
  },
  // No game on: a standby widget may have the tile.
  idle: (widget, data, now) => !(data as SportsData).games.some((game) => onNow(widget, game, now)),
  // On standby, a team's next game or last result is worth a turn.
  turn: (_widget, data) => (data as SportsData).games.length > 0,
  // A team logo from ESPN's image server, by a name the provider handed out.
  async asset(_widget, name, signal, memory) {
    const url = (memory.get("logos") as Map<string, string> | undefined)?.get(name);
    if (!url) return null;
    const response = await fetch(url, { signal });
    if (!response.ok) return null;
    const type = response.headers.get("content-type") ?? "image/png";
    if (!type.startsWith("image/")) return null;
    return { body: new Uint8Array(await response.arrayBuffer()), type };
  },
};

// Whether a game is in its on-the-wall window now.
export function onNow(widget: Pick<Sports, "before" | "after">, game: Game, now: number): boolean {
  if (game.state === "in") return true;
  if (game.state === "pre") return Date.parse(game.start) - widget.before * MIN <= now;
  return game.endedAt !== undefined && now < game.endedAt + widget.after * MIN;
}

// Each team's next game and last result, asked for again every few hours,
// or once its next game has started. A team that fails keeps what it had.
async function keptTeams(widget: Sports, memory: Map<string, unknown>, now: number, signal: AbortSignal): Promise<Found[]> {
  const kept = memory.get("teams") as Kept | undefined;
  const started = kept?.found.some((found) => found.game.state === "pre" && Date.parse(found.game.start) <= now);
  if (kept && now - kept.at < TEAMS && !started) return kept.found;
  const results = await Promise.allSettled(widget.teams.map((team) => teamGames(team, widget.teams, signal)));
  const found = results.flatMap((result) => (result.status === "fulfilled" ? result.value : []));
  const fresh = results.every((result) => result.status === "fulfilled") || !kept ? found : [...found, ...kept.found];
  memory.set("teams", { at: now, found: fresh });
  return fresh;
}

// What the tile lists: games on now, each team's next game, and each team's
// latest final. Live first, then upcoming by start, then finals newest first.
export function pick(all: Game[], widget: Pick<Sports, "before" | "after">, memory: Map<string, unknown>, now: number): Game[] {
  const seenLive = (memory.get("live") as Set<string> | undefined) ?? new Set<string>();
  const ended = (memory.get("ended") as Map<string, number> | undefined) ?? new Map<string, number>();
  memory.set("live", seenLive);
  memory.set("ended", ended);
  for (const game of all) {
    if (game.state === "in") seenLive.add(game.id);
    if (game.state === "post" && !ended.has(game.id)) ended.set(game.id, seenLive.has(game.id) ? now : Math.min(now, Date.parse(game.start) + LENGTH));
  }
  const withEnd = all.map((game) => (game.state === "post" ? { ...game, endedAt: ended.get(game.id)! } : game));

  const keys = (game: Game) => [game.away, game.home].filter((side) => side.tracked).map((side) => `${game.league}/${side.abbr}`);
  const nextFor = new Map<string, Game>();
  const lastFor = new Map<string, Game>();
  for (const game of withEnd) {
    for (const key of keys(game)) {
      if (game.state === "pre") {
        const held = nextFor.get(key);
        if (!held || Date.parse(game.start) < Date.parse(held.start)) nextFor.set(key, game);
      } else if (game.state === "post") {
        const held = lastFor.get(key);
        if (!held || Date.parse(game.start) > Date.parse(held.start)) lastFor.set(key, game);
      }
    }
  }
  const chosen = new Map<string, Game>();
  for (const game of withEnd) if (game.state === "in" || onNow(widget, game, now)) chosen.set(game.id, game);
  for (const game of [...nextFor.values(), ...lastFor.values()]) chosen.set(game.id, game);

  const order = { in: 0, pre: 1, post: 2 } as const;
  return [...chosen.values()].sort(
    (a, b) => order[a.state] - order[b.state] || (a.state === "post" ? Date.parse(b.start) - Date.parse(a.start) : Date.parse(a.start) - Date.parse(b.start)),
  );
}
