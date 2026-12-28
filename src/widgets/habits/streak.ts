import { dateOf } from "../../shared/daily.ts";

// How well a habit is going, from the days it was done. One missed day never
// ends a streak and never counts towards it; two in a row end it. Missing one
// day does next to nothing to a habit, and a count that drops to zero for it
// makes people stop.

export const WINDOW = 28;
export const HISTORY = 84;

const pad = (n: number) => String(n).padStart(2, "0");

export function addDays(day: string, n: number): string {
  const date = dateOf(day, n);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Whole days from `a` to `b`. Counted in UTC, where every day has 24 hours.
export const daysBetween = (a: string, b: string): number => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

export type Standing = { streak: number; best: number; atRisk: boolean; missed: boolean; kept: number; of: number; days: string };

export function standing(done: ReadonlySet<string>, today: string): Standing {
  const past = [...done].filter((day) => day <= today).sort();
  const first = past[0];
  const last = past.at(-1);
  let run = 0;
  let best = 0;
  past.forEach((day, i) => {
    run = i > 0 && daysBetween(past[i - 1]!, day) <= 2 ? run + 1 : 1;
    best = Math.max(best, run);
  });
  // Today is not over, so it is not missed yet.
  const since = last ? daysBetween(last, today) : Infinity;
  const streak = since <= 2 ? run : 0;
  const started = first ? daysBetween(first, today) + 1 : 0;
  const of = Math.min(WINDOW, started) - (started > 0 && !done.has(today) ? 1 : 0);
  let days = "";
  for (let back = HISTORY - 1; back >= 0; back--) {
    const day = addDays(today, -back);
    days += done.has(day) ? "1" : first && day > first ? "0" : "-";
  }
  const kept = [...days.slice(-WINDOW)].filter((mark) => mark === "1").length;
  return { streak, best, atRisk: streak > 0 && since === 2, missed: started > 1 && !done.has(addDays(today, -1)), kept, of, days };
}

// Of the last seven days, how many had every one of these done.
export function fullDays(all: readonly ReadonlySet<string>[], today: string): number {
  if (all.length === 0) return 0;
  return Array.from({ length: 7 }, (_, back) => addDays(today, -back)).filter((day) => all.every((done) => done.has(day))).length;
}
