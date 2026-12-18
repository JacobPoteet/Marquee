import type { ViewProps } from "../views.ts";
import type { LunchData } from "./schema.ts";
import { Num } from "../Num.tsx";
import { Fill } from "../press.tsx";

// Fewer booked days than this turns clay, as the dashboard has it.
const LOW_BOOKED = 7;
// Below this many finished rounds a percentage claims too much.
const FEW_ROUNDS = 30;

// Beside the tile's name: today on a wide tile, which leads with the week,
// and the latest game on a large one.
export function LunchSummary({ widget, state }: ViewProps<"lunchspecial">) {
  const data = state?.data as LunchData | undefined;
  if (!data) return null;
  if (widget.size === "wide") return <span className={`ls-summary ${data.crowd ? "ls-good" : ""}`}>{count(players(data), "player")} today</span>;
  if (widget.size !== "large") return null;
  return <span className="ls-summary">{data.started > 0 && data.last ? `Last game ${new Date(data.last).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "No games yet today"}</span>;
}

// Today's players, then the last seven days beside the seven before them.
// Colour is kept for a change too big to be chance.
export function LunchSpecial({ widget, state }: ViewProps<"lunchspecial">) {
  const data = state?.data as LunchData | undefined;
  if (!data) return null;
  const { size } = widget;
  const href = `${widget.url.replace(/\/$/, "")}/admin`;
  const week = data.weeks.at(-1)?.players ?? 0;
  const before = data.weeks.at(-2)?.players ?? 0;

  return (
    <a className={`ls ls-${size}`} href={href} rel="noreferrer">
      <span className="ls-figures">
        {size !== "wide" && (
          <span className="ls-figure">
            <span className="ls-number">
              <Num value={players(data)} />
            </span>
            <span className="ls-words">
              <span>{players(data) === 1 ? "player" : "players"} today{data.today.new > 0 && `, ${data.today.new} new`}</span>
              <Pace data={data} />
            </span>
          </span>
        )}
        {(size === "wide" || size === "large") && (
          <span className="ls-figure">
            <span className={`ls-number ${size === "large" ? "is-second" : ""}`}>
              <Num value={week} />
            </span>
            <span className="ls-words">
              <span>players in 7 days</span>
              <Change data={data} />
            </span>
          </span>
        )}
        {size === "wide" && <Days days={data.days} />}
      </span>
      {size === "tall" && (
        <span className="ls-words">
          <span>
            <b>{week}</b> in 7 days, <b>{before}</b> before
          </span>
        </span>
      )}
      {(size === "tall" || size === "large") && <Days days={data.days} />}
      {size === "tall" && (
        <span className="ls-foot">
          <Booked days={data.booked} />
        </span>
      )}
      {size === "large" && (
        <span className="ls-foot">
          <Won won={data.won} />
          <Trend weeks={data.weeks} />
          <Booked days={data.booked} />
        </span>
      )}
    </a>
  );
}

// Against the usual count by this hour. The pace counts games, so it says so beside a count of players.
function Pace({ data }: { data: LunchData }) {
  const { ahead, started, crowd } = data;
  if (ahead === null) return <span className="ls-note">{count(started, "game")}</span>;
  const words = ahead === 0 ? "On the usual pace" : `${count(Math.abs(ahead), "game")} ${ahead > 0 ? "ahead of" : "behind"} usual`;
  return <span className={crowd ? "ls-good" : "ls-note"}>{words}</span>;
}

function Change({ data: { change } }: { data: LunchData }) {
  if (change.delta === 0) return <span className="ls-note">Same as the 7 before</span>;
  const tone = change.clear ? (change.delta > 0 ? "ls-good" : "ls-bad") : "ls-note";
  return (
    <span className={tone}>
      {Math.abs(change.delta)} {change.delta > 0 ? "more" : "fewer"} than the 7 before
    </span>
  );
}

// Each of the last seven days beside the same weekday a week earlier.
function Days({ days }: { days: LunchData["days"] }) {
  const max = Math.max(1, ...days.map((day) => day.players));
  const share = (n: number) => (n === 0 ? 0.02 : n / max);
  const half = days.length - 7;
  return (
    <span className="ls-days" role="img" aria-label="Players a day over the last 7 days, beside the 7 before">
      {days.slice(half).map((day, i) => {
        const earlier = days[half - 7 + i]?.players ?? 0;
        return (
          <span key={day.date} className="ls-day" title={`${weekday(day.date, "long")}: ${day.players}, the week before: ${earlier}`}>
            <span className="ls-bars">
              <Fill className="is-before" axis="y" share={share(earlier)} delay={i * 0.04} />
              <Fill axis="y" share={share(day.players)} delay={i * 0.04 + 0.02} />
            </span>
            <span className="ls-note">{weekday(day.date, "narrow")}</span>
          </span>
        );
      })}
    </span>
  );
}

function Won({ won }: { won: LunchData["won"] }) {
  if (won.of === 0) return null;
  return (
    <span>
      <b>{won.of < FEW_ROUNDS ? `${won.n} of ${won.of}` : `${Math.round((won.n / won.of) * 100)}%`}</b> won this week
    </span>
  );
}

// Week on week hides a slow slide, so this spans all five.
function Trend({ weeks }: { weeks: LunchData["weeks"] }) {
  const first = weeks[0];
  const last = weeks.at(-1);
  if (!first || !last) return null;
  return (
    <span>
      <b>
        {first.players} to {last.players}
      </b>{" "}
      a week over {weeks.length} weeks
    </span>
  );
}

function Booked({ days }: { days: number }) {
  if (days === 0) return <span className="ls-bad">No Special booked today</span>;
  return (
    <span className={days < LOW_BOOKED ? "ls-bad" : undefined}>
      Booked <b>{count(days, "day")}</b>
    </span>
  );
}

const players = ({ today }: LunchData) => today.new + today.returning;
const count = (n: number, word: string) => `${n.toLocaleString()} ${n === 1 ? word : `${word}s`}`;
// The date is the game's own day, not an instant, so no time zone moves it.
const weekday = (date: string, width: "long" | "narrow") => new Date(`${date}T00:00:00Z`).toLocaleDateString([], { weekday: width, timeZone: "UTC" });
