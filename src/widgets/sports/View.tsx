import { useState, useSyncExternalStore } from "react";
import { widgetId } from "../../shared/schema.ts";
import type { EditorProps, ViewProps } from "../views.ts";
import { useUnlock } from "../EditSheet.tsx";
import { EditList } from "../EditList.tsx";
import { useNow } from "../news/View.tsx";
import { leagueOf, leagues, type Game, type Side, type SportsData } from "./schema.ts";

// Which tiles have their team editor open. Kept outside the views so the
// sheet stays open while the tile reloads after each change.
const editors = new Set<number>();
const listeners = new Set<() => void>();
function setEditor(index: number, open: boolean): void {
  if (open) editors.add(index);
  else editors.delete(index);
  listeners.forEach((listener) => listener());
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

// "Live" beside the tile's name while a game is on, and an Edit button for
// the tracked teams when an edit code is set.
export function SportsAside({ state, index, edit }: ViewProps<"sports">) {
  const { gated, dialog } = useUnlock(edit);
  const data = state?.data as SportsData | undefined;
  const live = data?.games.some((game) => game.state === "in") ?? false;
  if (!live && !edit.enabled) return null;
  return (
    <span className="tile-aside">
      {live && (
        <span className="spt-live">
          <span className="spt-live-dot" aria-hidden="true" />
          Live
        </span>
      )}
      {edit.enabled && (
        <span className="tile-actions near">
          <button type="button" className="pill" onClick={() => gated(() => setEditor(index, true))}>
            Edit
          </button>
        </span>
      )}
      {dialog}
    </span>
  );
}

export function SportsEditor(props: ViewProps<"sports">) {
  const open = useSyncExternalStore(subscribe, () => editors.has(props.index));
  if (!open) return null;
  return <SportsTeams {...props} onClose={() => setEditor(props.index, false)} />;
}

// The team list, also opened from the widget menu for a tile not on the wall.
export function SportsTeams({ widget, page, index, edit, onClose }: EditorProps<"sports">) {
  return (
    <EditList
      title="Tracked teams"
      text={`Drag to reorder. Write a team as its league and ESPN's abbreviation: nfl/PIT, nhl/PIT, mlb/PIT. Leagues: ${Object.keys(leagues).join(", ")}.`}
      placeholder="Add a team, such as nba/BOS"
      noun="team"
      tracked={widget.teams.map((team) => ({ symbol: `${leagueOf(team.league)?.key ?? team.league}/${team.team.toUpperCase()}`, ...(team.label ? { label: team.label } : {}) }))}
      send={(op) => edit.sendTeam(page, index, op)}
      onClose={onClose}
    />
  );
}

// How many games each size lists. A large tile shows the first big.
const ROOM = { small: 1, wide: 1, tall: 3, large: 4 } as const;

export function Sports({ widget, state, page, index }: ViewProps<"sports">) {
  const data = state?.data as SportsData | undefined;
  const now = useNow(30_000);
  if (!data) return null;
  if (data.games.length === 0) {
    return (
      <div className="spt-none">
        <span className="spt-none-head">No games ahead</span>
        <span className="spt-none-sub">ESPN lists nothing for {widget.teams.length === 1 ? "this team" : "these teams"} yet</span>
      </div>
    );
  }
  const asset = (name: string) => `/api/widgets/${widgetId(page, index)}/assets/${name}`;
  const shown = data.games.slice(0, ROOM[widget.size]);
  const more = data.games.length - shown.length;
  return (
    <div className={`spt spt-${widget.size}`}>
      <ul className="spt-games">
        {shown.map((game, i) => (
          <li key={game.id}>
            <GameBlock game={game} asset={asset} now={now} big={widget.size === "large" && i === 0} />
          </li>
        ))}
      </ul>
      {more > 0 && widget.size !== "small" && <span className="spt-more">and {more} more</span>}
    </div>
  );
}

function GameBlock({ game, asset, now, big }: { game: Game; asset: (name: string) => string; now: number; big: boolean }) {
  const href = gamePage(game);
  const className = `spt-game spt-${game.state}${big ? " spt-big" : ""}`;
  const body = (
    <>
      <TeamLine side={game.away} game={game} asset={asset} />
      <TeamLine side={game.home} game={game} asset={asset} />
      <span className="spt-status">
        <span className="spt-detail">{game.state === "pre" ? startTime(game.start, now) : game.detail}</span>
        {game.broadcast && game.state !== "post" && <span className="spt-tv">{game.broadcast}</span>}
      </span>
    </>
  );
  return href ? (
    <a className={className} href={href} rel="noreferrer">
      {body}
    </a>
  ) : (
    <div className={className}>{body}</div>
  );
}

function TeamLine({ side, game, asset }: { side: Side; game: Game; asset: (name: string) => string }) {
  const other = side === game.away ? game.home : game.away;
  const lost = game.state === "post" && other.winner;
  // A tracked team's result: olive for a win, clay for a loss.
  const result = game.state === "post" && side.tracked && (side.winner || other.winner) ? (side.winner ? "W" : "L") : null;
  return (
    <span className={`spt-team${side.tracked ? " is-tracked" : ""}${lost ? " is-lost" : ""}`}>
      <Logo src={side.logo ? asset(side.logo) : null} abbr={side.abbr} />
      <span className="spt-name">{side.name}</span>
      {side.record && game.state === "pre" && <span className="spt-record">{side.record}</span>}
      {result && <span className={`spt-result spt-result-${result}`}>{result}</span>}
      <span className="spt-score">{side.score ?? ""}</span>
    </span>
  );
}

function Logo({ src, abbr }: { src: string | null; abbr: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <span className="spt-logo spt-logo-abbr" aria-hidden="true">
        {abbr.slice(0, 3)}
      </span>
    );
  }
  return <img className="spt-logo" src={src} alt="" onError={() => setFailed(true)} />;
}

// "7:00 PM" today, "Sat 1:00 PM" this week, "Jan 10" after that.
export function startTime(iso: string, now: number): string {
  const start = new Date(iso);
  const time = start.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const today = new Date(now);
  const sameDay = start.toDateString() === today.toDateString();
  if (sameDay) return time;
  const days = (start.getTime() - now) / 86_400_000;
  if (days > 0 && days < 6) return `${start.toLocaleDateString([], { weekday: "short" })} ${time}`;
  return start.toLocaleDateString([], { month: "short", day: "numeric" });
}

// The game's page on ESPN, where its data comes from.
function gamePage(game: Game): string | null {
  const league = leagueOf(game.league);
  if (!league) return null;
  const id = encodeURIComponent(game.id);
  if (league.path.startsWith("soccer/")) return `https://www.espn.com/soccer/match/_/gameId/${id}`;
  return league.key in leagues ? `https://www.espn.com/${league.key}/game/_/gameId/${id}` : null;
}
