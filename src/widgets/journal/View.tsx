import { useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { dateOf } from "../../shared/daily.ts";
import { addDays } from "../habits/streak.ts";
import { Num } from "../Num.tsx";
import type { ViewProps } from "../views.ts";
import { writtenDays } from "./days.ts";
import { openEntries } from "./Reader.tsx";
import type { JournalData, Memories } from "./schema.ts";
import { longDate, todayLine, yearLine } from "./words.ts";

// Weeks on the map, and years past named beside it.
const WEEKS = { small: 4, wide: 53, tall: 12, large: 53 } as const;
const YEARS = { small: 0, wide: 4, tall: 6, large: 8 } as const;

export function JournalAside({ widget, state }: ViewProps<"journal">) {
  const data = state?.data;
  if (!data || widget.size === "small" || widget.size === "tall") return null;
  return <span className="jr-aside">{yearLine(data.year)}</span>;
}

// The streak, a square for each day written, and the same day in years past.
// Pressing a day or a year opens what was written (Reader.tsx).
export function Journal({ widget, state, edit }: ViewProps<"journal">) {
  const data = state?.data;
  if (!data) return null;
  const { size } = widget;
  // On a wall nobody may change, nobody may read either.
  const open = edit.enabled ? (days: string[], day: string, memory: boolean) => openEntries({ widget: widget.id, days, day, memory, today: data.today }) : null;
  const streak = (
    <span className="jr-figure">
      <span className="jr-number">
        <Num value={data.streak} />
      </span>
      <span className="jr-words">
        <span>day streak</span>
        {size !== "small" && <span className="jr-note">{todayLine(data)}</span>}
      </span>
    </span>
  );
  const memories = data.memories && YEARS[size] > 0 && <Years memories={data.memories} most={YEARS[size]} open={open} />;
  const map = <Map data={data} weeks={WEEKS[size]} months={size === "large"} open={open} />;
  return (
    <div className={`jr jr-${size}`}>
      {size === "wide" ? (
        <span className="jr-top">
          {streak}
          {memories}
        </span>
      ) : (
        streak
      )}
      {map}
      {size !== "wide" && memories}
      {size === "large" && (
        <span className="jr-foot">
          Best streak <b>{data.best === 1 ? "1 day" : `${data.best} days`}</b>
        </span>
      )}
      {data.behind && size !== "small" && <span className="jr-behind">{data.behind}</span>}
    </div>
  );
}

type Open = ((days: string[], day: string, memory: boolean) => void) | null;

function Years({ memories, most, open }: { memories: Memories; most: number; open: Open }) {
  const { kind, days } = memories;
  const oldest = [...days].reverse();
  return (
    <span className="jr-years">
      <span className="jr-note">{kind === "day" ? "On this day" : "This week in"}</span>
      <span className="jr-chips">
        {days.slice(0, most).map((day) =>
          open ? (
            <button key={day} type="button" className="jr-year" title={longDate(day)} onClick={() => open(oldest, day, true)}>
              {day.slice(0, 4)}
            </button>
          ) : (
            <span key={day} className="jr-year">
              {day.slice(0, 4)}
            </span>
          ),
        )}
      </span>
    </span>
  );
}

const SAYS = ["nothing written", "a little written", "some written", "a page written", "a lot written"];
const shortDate = (day: string) => dateOf(day).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
// Where the arrow keys go: a column is a week, and a row a day of it.
const STEPS: Record<string, number> = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 };

function Map({ data, weeks, months, open }: { data: JournalData; weeks: number; months: boolean; open: Open }) {
  const { today } = data;
  const marks = [...data.days].slice(-((weeks - 1) * 7 + dateOf(today).getDay() + 1));
  const dayAt = (i: number) => addDays(today, i - marks.length + 1);
  // One square takes the Tab key, and the arrows move among the rest.
  const [held, setHeld] = useState<string | null>(null);
  const written = marks.flatMap((mark, i) => (Number(mark) > 0 ? [dayAt(i)] : []));
  const stop = held && written.includes(held) ? held : written.at(-1);

  const move = (event: KeyboardEvent<HTMLSpanElement>) => {
    const step = STEPS[event.key];
    const from = (event.target as HTMLElement).dataset.day;
    if (!step || !from) return;
    event.preventDefault();
    for (let day = addDays(from, step); day >= dayAt(0) && day <= today; day = addDays(day, step)) {
      const next = event.currentTarget.querySelector<HTMLElement>(`[data-day="${day}"]`);
      if (!next) continue;
      setHeld(day);
      next.focus();
      return;
    }
  };

  return (
    <span className={`jr-map${months ? " has-months" : ""}`} style={{ "--weeks": weeks } as CSSProperties} role="group" aria-label={`${written.length} days written in the last ${weeks} weeks`}>
      {months && <Months first={dayAt(0)} weeks={weeks} />}
      <span className="jr-days" onKeyDown={move}>
        {marks.map((mark, i): ReactNode => {
          const day = dayAt(i);
          const says = `${shortDate(day)}: ${SAYS[Number(mark) || 0]}`;
          if (Number(mark) > 0 && open) return <button key={day} type="button" data-day={day} tabIndex={day === stop ? 0 : -1} className={`is-${mark}`} title={says} aria-label={says} onClick={() => open(writtenDays(data), day, false)} />;
          return <i key={day} className={day === today && mark === "0" ? "is-today" : mark === "-" ? "is-before" : `is-${mark}`} title={mark === "-" ? undefined : says} />;
        })}
      </span>
    </span>
  );
}

// Each month's name over the week its first day falls in.
function Months({ first, weeks }: { first: string; weeks: number }) {
  const names = Array.from({ length: weeks }, (_, week) => {
    const sunday = addDays(first, week * 7);
    const next = addDays(sunday, 6);
    const starts = next.slice(0, 7) !== addDays(sunday, -1).slice(0, 7);
    // One that starts in the last weeks has no room for its name.
    return starts && week < weeks - 2 ? [{ week, name: dateOf(next).toLocaleDateString([], { month: "short" }) }] : [];
  }).flat();
  return (
    <span className="jr-months" aria-hidden="true">
      {names.map(({ week, name }) => (
        <span key={week} style={{ gridColumn: week + 1 }}>
          {name}
        </span>
      ))}
    </span>
  );
}
