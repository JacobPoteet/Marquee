import { z } from "zod";
import { placement, showModes } from "../placement.ts";

// Leagues by the short name a config uses, and where ESPN keeps each. Any
// other ESPN path works too, written as sport/league: soccer/ger.1.
// College scoreboards list only ranked teams unless asked for a division.
export const leagues: Record<string, { path: string; name: string; groups?: string }> = {
  nfl: { path: "football/nfl", name: "NFL" },
  "college-football": { path: "football/college-football", name: "College football", groups: "80" },
  nba: { path: "basketball/nba", name: "NBA" },
  wnba: { path: "basketball/wnba", name: "WNBA" },
  "mens-college-basketball": { path: "basketball/mens-college-basketball", name: "Men's college basketball", groups: "50" },
  "womens-college-basketball": { path: "basketball/womens-college-basketball", name: "Women's college basketball", groups: "50" },
  mlb: { path: "baseball/mlb", name: "MLB" },
  nhl: { path: "hockey/nhl", name: "NHL" },
  mls: { path: "soccer/usa.1", name: "MLS" },
  epl: { path: "soccer/eng.1", name: "Premier League" },
  "la-liga": { path: "soccer/esp.1", name: "La Liga" },
  "champions-league": { path: "soccer/uefa.champions", name: "Champions League" },
};

const aliases: Record<string, string> = { ncaaf: "college-football", ncaam: "mens-college-basketball", ncaaw: "womens-college-basketball" };

// A league name as the config writes it, or a raw ESPN sport/league path.
export function leagueOf(name: string): { key: string; path: string; name: string; groups?: string } | null {
  const key = aliases[name.toLowerCase()] ?? name.toLowerCase();
  const known = leagues[key];
  if (known) return { key, ...known };
  return /^[a-z]+\/[a-z0-9.-]+$/.test(key) ? { key, path: key, name: key } : null;
}

const unknownLeague = `Leagues: one of ${Object.keys(leagues).join(", ")}, or an ESPN path such as soccer/ger.1`;
const leagueName = z.string().refine((name) => leagueOf(name) !== null, unknownLeague);

// A team as ESPN abbreviates it within its league: nfl/PIT, or
// { league: nhl, team: PIT, label: Pens }. The part after the last slash is
// the team, so soccer/eng.1/ARS works too.
const team = z.union([
  z
    .string()
    .regex(/^.+\/[^/]+$/, "Write a team as league/TEAM, such as nfl/PIT")
    .refine((text) => leagueOf(text.slice(0, text.lastIndexOf("/"))) !== null, unknownLeague)
    .transform((text) => {
      const at = text.lastIndexOf("/");
      return { league: text.slice(0, at), team: text.slice(at + 1), label: undefined as string | undefined };
    }),
  z.object({ league: leagueName, team: z.string().min(1), label: z.string().optional() }),
], { error: `Write a team as league/TEAM, such as nfl/PIT. ${unknownLeague}` })
  // Aliases and case settle here, so nfl, NFL and the rest compare equal.
  .transform((team) => ({ ...team, league: leagueOf(team.league)!.key }));

export type Team = z.infer<typeof team>;

export const sportsSchema = z.object({
  type: z.literal("sports"),
  ...placement("wide"),
  title: z.string().default("Scores"),
  teams: z.array(team).min(1),
  // On standby by default: the tile comes onto the wall for a tracked team's
  // game and leaves after it. `show: always` keeps it up with the next game
  // and the last result between games.
  show: z.enum(showModes).default("standby"),
  // How many minutes before the start a game counts as on, and how long a
  // final score stays up after it.
  before: z.number().min(0).default(15),
  after: z.number().min(0).default(30),
});

export type GameState = "pre" | "in" | "post";

export type Side = {
  abbr: string;
  name: string;
  // As ESPN writes it; null before the game.
  score: string | null;
  // An asset name the provider fetches for the tile, or null.
  logo: string | null;
  record: string | null;
  winner: boolean;
  // One of the teams the config tracks.
  tracked: boolean;
};

export type Game = {
  id: string;
  league: string;
  // ISO time of the start.
  start: string;
  state: GameState;
  // While on: "Q3 4:12", "Bot 7th", "2nd - 12:30". After: "Final", "Final/OT".
  detail: string;
  away: Side;
  home: Side;
  // Where to watch, such as "ESPN+".
  broadcast: string | null;
  // When Marquee saw the final, in ms, so it can step aside `after` later.
  endedAt?: number;
};

// Live games first, then the next ones by start, then the latest finals.
export type SportsData = { games: Game[] };
