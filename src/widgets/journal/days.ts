import { dateOf, isDay } from "../../shared/daily.ts";
import { addDays, daysBetween, standing } from "../habits/streak.ts";
import type { JournalData, Memories } from "./schema.ts";

// What the tile shows, worked out from which days have an entry.

export const WEEKS = 53;
// Words that make a day one shade darker.
const STEPS = [100, 250, 500];
const NEAR = 3;

export const levelOf = (words: number): number => 1 + STEPS.filter((step) => words >= step).length;

// `words` holds how many were written on each day with an entry.
export function writing(words: ReadonlyMap<string, number>, today: string): Pick<JournalData, "days" | "streak" | "best" | "atRisk" | "wrote" | "year"> {
  const written = new Set([...words.keys()].filter((day) => day <= today));
  const first = [...written].sort()[0];
  const { streak, best, atRisk } = standing(written, today);
  let days = "";
  for (let back = (WEEKS - 1) * 7 + dateOf(today).getDay(); back >= 0; back--) {
    const day = addDays(today, -back);
    days += written.has(day) ? levelOf(words.get(day)!) : first && day > first ? "0" : "-";
  }
  return { days, streak, best, atRisk, wrote: written.has(today), year: [...written].filter((day) => day.slice(0, 4) === today.slice(0, 4)).length };
}

// The same date in each year past, or, when no year has it, the nearest day
// within three. The 29th of February comes round on the 28th.
export function memoriesOf(written: ReadonlySet<string>, today: string): Memories | null {
  const year = Number(today.slice(0, 4));
  const first = Number([...written].sort()[0]?.slice(0, 4) ?? year);
  const years = Array.from({ length: Math.max(0, year - first + 1) }, (_, i) => year - 1 - i);
  const dates = [today.slice(4), ...(today.endsWith("-02-28") && !isDay(`${year}-02-29`) ? ["-02-29"] : [])];
  const same = years.flatMap((past) => dates.map((date) => `${past}${date}`).filter((day) => written.has(day)).reverse());
  if (same.length > 0) return { kind: "day", days: same };
  const near = years.flatMap((past) => {
    const middle = isDay(`${past}${today.slice(4)}`) ? `${past}${today.slice(4)}` : `${past}-02-28`;
    const offsets = Array.from({ length: NEAR }, (_, i) => [-(i + 1), i + 1]).flat();
    const day = offsets.map((offset) => addDays(middle, offset)).find((candidate) => written.has(candidate));
    return day && daysBetween(day, today) > 300 ? [day] : [];
  });
  return near.length > 0 ? { kind: "week", days: near } : null;
}

// Each day with an entry on the map, the oldest first.
export const writtenDays = ({ days, today }: Pick<JournalData, "days" | "today">): string[] => [...days].flatMap((mark, i) => (Number(mark) > 0 ? [addDays(today, i - days.length + 1)] : []));
