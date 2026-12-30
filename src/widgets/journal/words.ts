import { dateOf } from "../../shared/daily.ts";
import type { EntryMedia } from "../../shared/journal.ts";
import { daysBetween } from "../habits/streak.ts";
import type { JournalData } from "./schema.ts";

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

export function todayLine({ wrote, atRisk, streak }: Pick<JournalData, "wrote" | "atRisk" | "streak">): string {
  if (wrote) return "Written today";
  return atRisk ? `Write today to keep ${streak === 1 ? "it" : `your ${streak}`}` : "Nothing yet today";
}

export const yearLine = (days: number) => `${count(days, "day")} this year`;

export const longDate = (day: string) => dateOf(day).toLocaleDateString([], { month: "long", day: "numeric", year: "numeric" });
export const weekday = (day: string) => dateOf(day).toLocaleDateString([], { weekday: "long" });

// How long ago a day was: by the calendar for years, so the same date last
// year is one year ago whether or not a leap day fell between.
export function ago(day: string, today: string): string {
  const days = daysBetween(day, today);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 31) return `${days} days ago`;
  const months = (Number(today.slice(0, 4)) - Number(day.slice(0, 4))) * 12 + Number(today.slice(5, 7)) - Number(day.slice(5, 7)) - (today.slice(8) < day.slice(8) ? 1 : 0);
  return months < 12 ? `${count(Math.max(1, months), "month")} ago` : `${count(Math.floor(months / 12), "year")} ago`;
}

// "2 photos and 1 video, in Day One", which has them and Marquee does not.
export function mediaLine({ photos, videos, audio, files }: EntryMedia): string | null {
  const parts = [photos && count(photos, "photo"), videos && count(videos, "video"), audio && count(audio, "recording"), files && count(files, "file")].filter((part): part is string => Boolean(part));
  if (parts.length === 0) return null;
  return `${parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`}, in Day One`;
}
