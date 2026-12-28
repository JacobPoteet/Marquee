import { motion } from "motion/react";
import type { CSSProperties } from "react";
import { transition } from "../../client/springs.ts";
import { dateOf } from "../../shared/daily.ts";
import type { HabitState } from "./schema.ts";
import type { Ticks } from "./useHabits.ts";
import { addDays } from "./streak.ts";
import { bowOf, dayCount, fullLine } from "./words.ts";
import "./habits.css";

// The round tick: a ring, filled with a check once it is done.
export function Mark({ done }: { done: boolean }) {
  return (
    <span className={`hb-mark${done ? " is-done" : ""}`} aria-hidden="true">
      <motion.svg viewBox="0 0 24 24" initial={false} animate={{ scale: done ? 1 : 0 }} transition={transition("pop")}>
        <circle cx="12" cy="12" r="12" />
        <path d="M6.8 12.6l3.5 3.5 7-7.6" />
      </motion.svg>
    </span>
  );
}

const KINDS: Record<string, { name: string; words: string }> = {
  "1": { name: "is-done", words: "done" },
  "0": { name: "is-missed", words: "missed" },
  "-": { name: "is-before", words: "not started" },
};

const longDay = (day: string) => dateOf(day).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });

// The last days in a row, today at the end. A missed day is a small ring
// rather than a paler disc, so the difference never rests on colour.
export function Dots({ habit, today, count }: { habit: HabitState; today: string; count: number }) {
  const days = habit.days.slice(-count);
  return (
    <span className="hb-dots" role="img" aria-label={`${[...days].filter((mark) => mark === "1").length} of the last ${count} days`} style={{ "--n": count } as CSSProperties}>
      {[...days].map((mark, i) => {
        const day = addDays(today, i - days.length + 1);
        const last = i === days.length - 1;
        return <i key={day} className={`${last && mark !== "1" ? "is-today" : KINDS[mark]!.name}`} title={`${longDay(day)}: ${last && mark !== "1" ? "not yet" : KINDS[mark]!.words}`} />;
      })}
    </span>
  );
}

// Twelve weeks, a column each from Sunday down, as the GitHub map has them.
export function Weeks({ habit, today }: { habit: HabitState; today: string }) {
  const pad = (dateOf(today).getDay() + 1) % 7;
  // The oldest days that would start a thirteenth column stay out.
  const days = habit.days.slice(pad === 0 ? 0 : 7 - pad);
  return (
    <span className="hb-weeks" role="img" aria-label={`${habit.name}: ${habit.kept} of the last ${habit.of} days`}>
      {[...days].map((mark, i) => {
        const day = addDays(today, i - days.length + 1);
        const last = i === days.length - 1;
        return <i key={day} className={last && mark !== "1" ? "is-today" : KINDS[mark]!.name} title={`${longDay(day)}: ${last && mark !== "1" ? "not yet" : KINDS[mark]!.words}`} />;
      })}
    </span>
  );
}

export function streakWords({ streak, atRisk }: HabitState): string {
  if (streak === 0) return "";
  return atRisk ? `Keep your ${dayCount(streak)}` : dayCount(streak);
}

// One habit as a row to press. Where nothing can be changed it is only read.
// `brief` leaves out the nudge to keep a streak, for a narrow tile.
export function Row({ habit, today, ticks, dots, brief = false }: { habit: HabitState; today: string; ticks: Ticks; dots: number; brief?: boolean }) {
  const streak = streakWords(brief ? { ...habit, atRisk: false } : habit);
  const inside = (
    <>
      <Mark done={habit.done} />
      <span className="hb-name">{habit.name}</span>
      {dots > 0 && <Dots habit={habit} today={today} count={dots} />}
      <span className="hb-streak">{streak}</span>
    </>
  );
  if (!ticks.able) return <div className={`hb-row${habit.done ? " is-done" : ""}`}>{inside}</div>;
  return (
    <button type="button" role="checkbox" aria-checked={habit.done} aria-label={`${habit.name}${habit.streak > 0 ? `, ${streakWords(habit)}` : ""}`} className={`hb-row${habit.done ? " is-done" : ""}`} onClick={() => ticks.tick(habit)}>
      {inside}
    </button>
  );
}

const RAYS = [-72, -48, -24, 0, 24, 48, 72];
// Where each mote flies to, from the sun, and when it sets off.
const MOTES = Array.from({ length: 18 }, (_, i) => {
  const angle = ((-85 + (170 * i) / 17) * Math.PI) / 180;
  const reach = 62 + ((i * 37) % 34);
  return { x: Math.sin(angle) * reach, y: -Math.cos(angle) * reach * 0.8, delay: 0.75 + ((i * 53) % 40) / 100, tone: i % 3 };
});

// Everything done: the sun comes up. `fresh` plays it, once, as the last one
// is ticked; otherwise it is already risen.
export function Bow({ day, count, full, fresh }: { day: string; count: number; full: number; fresh: boolean }) {
  return (
    <div className={`hb-bow${fresh ? " is-fresh" : ""}`} role="status">
      <svg className="hb-sun" viewBox="0 0 220 116" aria-hidden="true">
        <defs>
          <clipPath id="hb-horizon">
            <rect x="0" y="-40" width="220" height="142" />
          </clipPath>
        </defs>
        <g clipPath="url(#hb-horizon)">
          <g className="hb-rays">
            {RAYS.map((angle) => (
              <line key={angle} x1="110" y1="46" x2="110" y2="30" pathLength="1" transform={`rotate(${angle} 110 100)`} />
            ))}
          </g>
          <circle className="hb-disc" cx="110" cy="100" r="42" />
        </g>
        <line className="hb-ground" x1="20" y1="102" x2="200" y2="102" />
        {fresh && MOTES.map((mote, i) => <circle key={i} className={`hb-mote tone-${mote.tone}`} cx="110" cy="92" r="3.2" style={{ "--x": `${mote.x}px`, "--y": `${mote.y}px`, "--wait": `${mote.delay}s` } as CSSProperties} />)}
      </svg>
      <div className="hb-bow-words">
        <span className="hb-bow-head">{bowOf(day, count)}</span>
        <span className="hb-sub">{fullLine(full)}</span>
      </div>
    </div>
  );
}
