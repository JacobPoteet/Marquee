import { useState } from "react";
import { clockFormat, timeOf } from "../../client/daily/rules.ts";
import { useNow } from "../../client/useNow.ts";
import { OPEN_DAILY } from "../../client/daily/useDaily.ts";
import { useFit } from "../useFit.ts";
import type { ViewProps } from "../views.ts";
import type { Widget } from "../schemas.ts";
import { Bow, Row } from "./parts.tsx";
import type { HabitsData, HabitState } from "./schema.ts";
import { SHOW_HABITS } from "./Sheet.tsx";
import { useTicks, useTurned, type Ticks } from "./useHabits.ts";
import { awayLine, headline, outingLines, planLine, streakLine } from "./words.ts";

// A reminder holds the tile this long before the list comes back.
const REMINDS = 20 * 60_000;

// "2 of 3", which opens the history.
export function HabitsAside({ state }: ViewProps<"habits">) {
  const data = state?.data as HabitsData | undefined;
  if (!data) return null;
  const done = data.habits.filter((habit) => habit.done).length;
  return (
    <button type="button" className="hb-aside" onClick={() => window.dispatchEvent(new Event(SHOW_HABITS))} title="How it is going">
      {done} of {data.habits.length}
    </button>
  );
}

// The wall's own way of writing a time, without the zeros on the hour.
export const clockOf = (widgets: readonly Widget[]) => {
  const hour12 = clockFormat(widgets);
  return (iso: string) => timeOf(Date.parse(iso), hour12).replace(":00 ", " ");
};

// The list to tick, or one thing at a time: a reminder, someone out on a
// walk, or a bow once everything is done.
export function Habits(props: ViewProps<"habits">) {
  const data = props.state?.data as HabitsData | undefined;
  return data ? <Face {...props} data={data} /> : null;
}

function Face({ widget, state, widgets, edit, data }: ViewProps<"habits"> & { data: HabitsData }) {
  const now = useNow(15_000);
  const ticks = useTicks(data, edit);
  const time = clockOf(widgets);
  // Pressing All of them puts a reminder away without answering it.
  const [away, setAway] = useState<string | null>(null);
  const fresh = useTurned(ticks.all);

  const out = data.out && ticks.habits.find((habit) => habit.id === data.out!.habit && !habit.done);
  const nudge = data.nudge && data.nudge.key !== away && (state?.turn === "new" || now - Date.parse(data.nudge.at) < REMINDS) ? ticks.habits.find((habit) => habit.id === data.nudge!.habit && !habit.done) : undefined;

  return (
    <div className={`hb hb-${widget.size}`}>
      {out ? (
        <Out habit={out} since={data.out!.since} now={now} time={time} ticks={ticks} />
      ) : nudge ? (
        <Reminder habit={nudge} now={now} time={time} ticks={ticks} small={widget.size === "small"} page={data.page && nudge.ticks !== "hand"} onAll={() => setAway(data.nudge!.key)} />
      ) : ticks.all ? (
        <Bow day={data.day} count={ticks.habits.length} full={Math.max(1, data.full)} fresh={fresh} />
      ) : (
        <List size={widget.size} data={data} now={now} time={time} ticks={ticks} />
      )}
      {ticks.problem && <p className="hb-problem">{ticks.problem}</p>}
      {ticks.dialog}
    </div>
  );
}

type Shared = { now: number; time: (iso: string) => string; ticks: Ticks };

const DOTS = { small: 0, wide: 14, tall: 14, large: 28 } as const;

function List({ size, data, now, time, ticks }: Shared & { size: keyof typeof DOTS; data: HabitsData }) {
  const ref = useFit<HTMLUListElement>(0.7);
  // A small tile has room for the next thing to do.
  const shown = size === "small" ? ticks.habits.filter((habit) => !habit.done).slice(0, 2) : ticks.habits;
  const going = ticks.habits.find((habit) => habit.outing && !habit.done);
  // Past three, a wide tile sets them in two columns and drops the days.
  const many = size === "wide" && shown.length > 3;
  return (
    <>
      <ul className={`hb-list${many ? " is-many" : ""}`} ref={ref}>
        {shown.map((habit) => (
          <li key={habit.id}>
            <Row habit={habit} today={data.day} ticks={ticks} dots={many ? 0 : DOTS[size]} brief={many || size === "tall"} />
          </li>
        ))}
      </ul>
      {going && size !== "small" && <p className="hb-plan">{planLine(going, time, now)}</p>}
    </>
  );
}

function Reminder({ habit, now, time, ticks, small, page, onAll }: Shared & { habit: HabitState; small: boolean; page: boolean; onAll: () => void }) {
  const lines = habit.outing ? outingLines(habit.outing, time, now, { streak: habit.streak, atRisk: habit.atRisk }) : [streakLine(habit)];
  return (
    <div className="hb-one">
      <span className="hb-head">{headline(habit)}</span>
      {(small ? lines.slice(0, 1) : lines).map((line) => <span key={line} className="hb-line">{line}</span>)}
      {ticks.able && (
        <span className="hb-acts">
          {habit.outing ? (
            <>
              <button type="button" className="hb-act is-main" onClick={() => ticks.out(habit, true)}>
                Heading out
              </button>
              {!small && (
                <button type="button" className="hb-act" onClick={() => ticks.tick(habit, true)}>
                  I went
                </button>
              )}
            </>
          ) : (
            <>
              {page && (
                <button type="button" className="hb-act is-main" onClick={() => window.dispatchEvent(new Event(OPEN_DAILY))}>
                  Open the page
                </button>
              )}
              {(!page || !small) && (
                <button type="button" className={`hb-act${page ? "" : " is-main"}`} onClick={() => ticks.tick(habit, true)}>
                  Done
                </button>
              )}
            </>
          )}
          <button type="button" className="hb-act" onClick={() => ticks.later(habit)}>
            Later
          </button>
          {!small && ticks.habits.length > 1 && (
            <button type="button" className="hb-act is-quiet" onClick={onAll}>
              See all
            </button>
          )}
        </span>
      )}
    </div>
  );
}

function Out({ habit, since, now, time, ticks }: Shared & { habit: HabitState; since: string }) {
  const minutes = Math.max(0, Math.floor((now - Date.parse(since)) / 60_000));
  const gone = minutes < 1 ? "Enjoy it." : minutes < 60 ? `${minutes} min so far.` : `${Math.floor(minutes / 60)} h ${minutes % 60} min so far.`;
  return (
    <div className="hb-one">
      <span className="hb-head">{awayLine(habit)}</span>
      <span className="hb-line">
        Left at {time(since)}. {gone}
      </span>
      {ticks.able && (
        <span className="hb-acts">
          <button type="button" className="hb-act is-main" onClick={() => ticks.tick(habit, true)}>
            I’m back
          </button>
          <button type="button" className="hb-act" onClick={() => ticks.out(habit, false)}>
            Didn’t go
          </button>
        </span>
      )}
    </div>
  );
}
