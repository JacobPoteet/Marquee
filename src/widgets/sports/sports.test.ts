import { afterEach, describe, expect, it, vi } from "vitest";
import { parse } from "yaml";
import { parseConfig } from "../../server/config.ts";
import type { WidgetOf } from "../schemas.ts";
import { applyTeamEdit, teamEdit, type TeamEdit } from "./edit.ts";
import { toGame, type RawEvent } from "./espn.ts";
import { onNow, pick, sportsProvider } from "./provider.ts";
import type { Game, SportsData } from "./schema.ts";

const MIN = 60_000;
const NOW = Date.parse("2026-12-20T19:30:00Z");

function sports(yaml: string): WidgetOf<"sports"> {
  const result = parseConfig(`pages: [{ name: Home, widgets: [${yaml}] }]`, {});
  if (!result.ok) throw new Error(result.errors.join("; "));
  return result.config.pages[0]!.widgets[0] as WidgetOf<"sports">;
}

// A scoreboard event shaped as ESPN sends one.
function event(id: string, state: "pre" | "in" | "post", start: string, away = "BAL", home = "PIT", extra: Partial<{ detail: string; awayScore: string; homeScore: string; homeWins: boolean }> = {}): RawEvent {
  return {
    id,
    date: start,
    competitions: [
      {
        date: start,
        status: { type: { state, shortDetail: extra.detail ?? (state === "post" ? "Final" : state === "in" ? "4:12 - 3rd" : "12/20 - 1:00 PM EST") } },
        broadcasts: [{ names: ["CBS"] }],
        competitors: [
          { homeAway: "home", score: extra.homeScore ?? "0", winner: extra.homeWins ?? false, team: { id: "23", abbreviation: home, shortDisplayName: home === "PIT" ? "Steelers" : home, logo: `https://a.espncdn.com/${home}.png` }, records: [{ type: "total", summary: "10-4" }] },
          { homeAway: "away", score: extra.awayScore ?? "0", winner: extra.homeWins === false && state === "post", team: { id: "33", abbreviation: away, shortDisplayName: away === "BAL" ? "Ravens" : away, logo: `https://a.espncdn.com/${away}.png` } },
        ],
      },
    ],
  };
}

const steelers = [{ league: "nfl", team: "PIT", label: undefined }];

describe("sports config", () => {
  it("reads league/TEAM and objects, settles league aliases and case, and goes on standby by default", () => {
    const widget = sports("{ type: sports, teams: [nfl/PIT, { league: NHL, team: pit, label: Pens }, ncaaf/PSU, soccer/eng.1/ARS] }");
    expect(widget.teams).toEqual([
      { league: "nfl", team: "PIT", label: undefined },
      { league: "nhl", team: "pit", label: "Pens" },
      { league: "college-football", team: "PSU", label: undefined },
      { league: "soccer/eng.1", team: "ARS", label: undefined },
    ]);
    expect(widget).toMatchObject({ show: "standby", size: "wide", before: 15, after: 30, title: "Scores" });
  });

  it("names the leagues it knows when one is wrong", () => {
    const result = parseConfig("pages: [{ name: Home, widgets: [{ type: sports, teams: [cricket/IND] }] }]", {});
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(" ")).toContain("Leagues: one of nfl, college-football");
  });
});

describe("toGame", () => {
  it("keeps the fields the tile shows and marks the tracked side", () => {
    const found = toGame(event("1", "in", "2026-12-20T18:00Z", "BAL", "PIT", { homeScore: "17", awayScore: "14" }), "nfl", steelers)!;
    expect(found.game).toMatchObject({ id: "1", state: "in", detail: "4:12 - 3rd", broadcast: "CBS", start: "2026-12-20T18:00:00.000Z" });
    expect(found.game.home).toMatchObject({ abbr: "PIT", name: "Steelers", score: "17", tracked: true, record: "10-4", logo: "nfl-23" });
    expect(found.game.away).toMatchObject({ abbr: "BAL", score: "14", tracked: false, logo: "nfl-33" });
    expect(found.logos).toEqual({ "nfl-23": "https://a.espncdn.com/PIT.png", "nfl-33": "https://a.espncdn.com/BAL.png" });
  });

  it("reads a schedule's score objects, and builds a pro team's logo when ESPN leaves it out", () => {
    const raw: RawEvent = {
      id: "2",
      date: "2026-12-14T18:00Z",
      competitions: [
        {
          status: { type: { state: "post", shortDetail: "Final" } },
          competitors: [
            { homeAway: "home", winner: true, score: { value: 24, displayValue: "24" }, team: { id: "23", abbreviation: "PIT", logos: [{ href: "https://x/pit.png", rel: ["full", "default"] }] } },
            { homeAway: "away", winner: false, score: { value: 10, displayValue: "10" }, team: { id: "4", abbreviation: "CIN" } },
          ],
        },
      ],
    };
    const found = toGame(raw, "nfl", steelers)!;
    expect(found.game.home).toMatchObject({ score: "24", winner: true });
    expect(found.game.away.score).toBe("10");
    expect(found.logos).toEqual({ "nfl-23": "https://x/pit.png", "nfl-4": "https://a.espncdn.com/i/teamlogos/nfl/500/cin.png" });
  });

  it("hides the 0-0 score ESPN sends before a game, and drops an event with no teams", () => {
    expect(toGame(event("3", "pre", "2026-12-21T18:00Z"), "nfl", steelers)!.game.home.score).toBeNull();
    expect(toGame({ id: "4", competitions: [{ competitors: [] }] }, "nfl", steelers)).toBeNull();
  });
});

const game = (id: string, state: Game["state"], start: string, extra: Partial<Game> = {}): Game => ({
  ...toGame(event(id, state, start), "nfl", steelers)!.game,
  ...extra,
});
const window = { before: 15, after: 30 };

describe("on the wall", () => {
  it("counts a game from `before` minutes ahead to `after` minutes past its final", () => {
    expect(onNow(window, game("1", "pre", "2026-12-20T19:50:00Z"), NOW)).toBe(false);
    expect(onNow(window, game("1", "pre", "2026-12-20T19:45:00Z"), NOW)).toBe(true);
    expect(onNow(window, game("1", "in", "2026-12-20T18:00:00Z"), NOW)).toBe(true);
    expect(onNow(window, game("1", "post", "2026-12-20T16:00:00Z", { endedAt: NOW - 29 * MIN }), NOW)).toBe(true);
    expect(onNow(window, game("1", "post", "2026-12-20T16:00:00Z", { endedAt: NOW - 31 * MIN }), NOW)).toBe(false);
  });

  it("ends a final it watched when it saw it, and one it only found later at start plus three hours", () => {
    const memory = new Map<string, unknown>();
    pick([game("live", "in", "2026-12-20T18:00:00Z")], window, memory, NOW);
    const later = NOW + 10 * MIN;
    const games = pick([game("live", "post", "2026-12-20T18:00:00Z"), game("old", "post", "2026-12-20T12:00:00Z")], window, memory, later);
    expect(games.find((g) => g.id === "live")?.endedAt).toBe(later);
    expect(games.find((g) => g.id === "old")).toBeUndefined();
    expect((memory.get("ended") as Map<string, number>).get("old")).toBe(Date.parse("2026-12-20T15:00:00Z"));
  });

  it("lists games on now, then each team's next game, then its latest final", () => {
    const games = pick(
      [
        game("next2", "pre", "2027-01-03T18:00:00Z"),
        game("last", "post", "2026-12-14T18:00:00Z"),
        game("next", "pre", "2026-12-27T18:00:00Z"),
        game("older", "post", "2026-12-07T18:00:00Z"),
        game("now", "in", "2026-12-20T18:00:00Z"),
      ],
      window,
      new Map(),
      NOW,
    );
    expect(games.map((g) => g.id)).toEqual(["now", "next", "last"]);
  });
});

describe("sportsProvider", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  function stubEspn(board: RawEvent[]) {
    const fetch = vi.fn(async (url: string) => {
      if (url.includes("/scoreboard")) return Response.json({ events: board });
      if (url.endsWith("/schedule")) return Response.json({ events: [event("last", "post", "2026-12-14T18:00Z", "CIN", "PIT", { homeScore: "24", awayScore: "10", homeWins: true })] });
      if (url.includes("/teams/")) return Response.json({ team: { nextEvent: [event("next", "pre", "2026-12-27T18:00Z", "CAR")] } });
      if (url.endsWith(".png")) return new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/png" } });
      return new Response("", { status: 404 });
    });
    vi.stubGlobal("fetch", fetch);
    return fetch;
  }

  it("brings the tile on for a live game, checks every 20 s, and serves only logos it handed out", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    const fetch = stubEspn([event("live", "in", "2026-12-20T18:00Z", "BAL", "PIT", { homeScore: "17", awayScore: "14" })]);
    const widget = sports("{ type: sports, teams: [nfl/PIT] }");
    const memory = new Map<string, unknown>();
    const data = (await sportsProvider.fetch(widget, AbortSignal.timeout(1000), memory)) as SportsData;
    expect(data.games.map((g) => g.id)).toEqual(["live", "next", "last"]);
    expect(String(fetch.mock.calls[0]![0])).toBe("https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?limit=300");
    expect(sportsProvider.activity!.level(widget, data, NOW)).toBe("active");
    expect(sportsProvider.idle!(widget, data, NOW)).toBe(false);
    expect(sportsProvider.next!(widget, data)).toBe(20_000);
    expect(await sportsProvider.asset!(widget, "nfl-23", AbortSignal.timeout(1000), memory)).toMatchObject({ type: "image/png" });
    expect(await sportsProvider.asset!(widget, "nfl-999", AbortSignal.timeout(1000), memory)).toBeNull();
  });

  it("stays quiet and idle between games, checks every 15 min, and asks for team pages only every few hours", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    const fetch = stubEspn([]);
    const widget = sports("{ type: sports, teams: [nfl/PIT] }");
    const memory = new Map<string, unknown>();
    const data = (await sportsProvider.fetch(widget, AbortSignal.timeout(1000), memory)) as SportsData;
    expect(sportsProvider.activity!.level(widget, data, NOW)).toBe("quiet");
    expect(sportsProvider.idle!(widget, data, NOW)).toBe(true);
    expect(sportsProvider.next!(widget, data)).toBe(15 * MIN);
    await sportsProvider.fetch(widget, AbortSignal.timeout(1000), memory);
    expect(fetch.mock.calls.filter(([url]) => String(url).includes("/teams/"))).toHaveLength(2);
  });
});

const file = `# My wall
pages:
  - name: Home
    widgets:
      - type: clock
      # Games for the Pittsburgh teams.
      - type: sports
        teams: [nfl/PIT, { league: nhl, team: PIT, label: Pens }]
`;

const run = (op: TeamEdit["op"], text = file): string => {
  const result = applyTeamEdit(text, { page: 0, widget: 1, op });
  if (!result.ok) throw new Error(result.error);
  return result.text;
};
const teams = (text: string): unknown[] => (parse(text) as { pages: Array<{ widgets: Array<{ teams: unknown[] }> }> }).pages[0]!.widgets[1]!.teams;
const add = (symbol: string) => teamEdit.parse({ page: 0, widget: 1, op: { op: "add", symbol } }).op;

describe("applyTeamEdit", () => {
  it("adds a team as league/TEAM, settling the league's alias, and keeps the comments", () => {
    const text = run(add("NCAAF/psu"));
    expect(teams(text)).toEqual(["nfl/PIT", { league: "nhl", team: "PIT", label: "Pens" }, "college-football/PSU"]);
    expect(text).toContain("# Games for the Pittsburgh teams.");
  });

  it("refuses a team already tracked, written either way", () => {
    expect(applyTeamEdit(file, { page: 0, widget: 1, op: add("nhl/pit") })).toEqual({ ok: false, error: "nhl/PIT is already tracked" });
  });

  it("removes and moves a team by league/TEAM, and keeps at least one", () => {
    expect(teams(run({ op: "remove", symbol: "nhl/PIT" }))).toEqual(["nfl/PIT"]);
    expect(teams(run({ op: "move", symbol: "nhl/PIT", index: 0 }))).toEqual([{ league: "nhl", team: "PIT", label: "Pens" }, "nfl/PIT"]);
    const one = run({ op: "remove", symbol: "nhl/PIT" });
    expect(applyTeamEdit(one, { page: 0, widget: 1, op: { op: "remove", symbol: "nfl/PIT" } })).toEqual({ ok: false, error: "Keep at least one team" });
  });

  it("turns away text that is not league/TEAM, and a league it does not know", () => {
    expect(teamEdit.safeParse({ page: 0, widget: 1, op: { op: "add", symbol: "PIT" } }).success).toBe(false);
    expect(teamEdit.safeParse({ page: 0, widget: 1, op: { op: "add", symbol: "cricket/IND" } }).success).toBe(false);
  });
});
