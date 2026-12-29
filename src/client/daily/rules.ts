import { dateOf, smallHours, type DailyConfig } from "../../shared/daily.ts";
import { sunTimes, type Place } from "../../shared/sun.ts";
import { endMs, startMs } from "../../widgets/calendar/times.ts";
import type { CalendarEvent } from "../../widgets/calendar/schema.ts";
import { condition } from "../../widgets/weather/conditions.ts";
import type { Widget } from "../../widgets/schemas.ts";
import type { WeatherData } from "../../widgets/weather/location.ts";

// What the daily page decides, apart from how it looks: whether an open goes
// to the page, how the writing timer runs, and the day in words.

const MIN = 60_000;

// Whether this load goes straight to the daily page. A reload or a restart
// for an update was nobody opening Marquee, and an open in the small hours is
// the end of the day before, so both leave the wall up with the button.
export function opensPage({ daily, seen, opened, now }: { daily: Pick<DailyConfig, "open" | "day_start">; seen: boolean; opened: boolean; now: number }): boolean {
  return !seen && opened && daily.open === "page" && !smallHours(now, daily.day_start);
}

/* The writing timer. It runs to a clock time, so a reload or a slow frame
   never stretches it. */

// `endsAt` is null while paused, when `left` holds what is left in ms.
// `saved` says a saved page ended it, not the clock.
export type Timer = { minutes: number; endsAt: number | null; left: number; rung: boolean; saved?: true };

export const newTimer = (minutes: number, now: number): Timer => ({ minutes, endsAt: now + minutes * MIN, left: 0, rung: false });
export const leftOf = (timer: Timer, now: number): number => Math.max(0, timer.endsAt === null ? timer.left : timer.endsAt - now);
export const isDone = (timer: Timer, now: number): boolean => leftOf(timer, now) === 0;
export const doneShare = (timer: Timer, now: number): number => Math.min(1, Math.max(0, 1 - leftOf(timer, now) / (timer.minutes * MIN)));

export function pauseTimer(timer: Timer, now: number): Timer {
  return timer.endsAt === null ? { ...timer, endsAt: now + timer.left, left: 0 } : { ...timer, endsAt: null, left: leftOf(timer, now) };
}

export function extendTimer(timer: Timer, minutes: number, now: number): Timer {
  const left = leftOf(timer, now) + minutes * MIN;
  const paused = timer.endsAt === null;
  return { minutes: timer.minutes + minutes, endsAt: paused ? null : now + left, left: paused ? left : 0, rung: false };
}

export function timerWords(timer: Timer, now: number): string {
  const minutes = Math.ceil(leftOf(timer, now) / MIN);
  if (minutes === 0) return timer.minutes === 1 ? "That’s a minute" : `That’s ${timer.minutes} minutes`;
  return minutes === 1 ? "Last minute" : `${minutes} minutes left`;
}

/* The day in words. */

// Whether the wall's clock counts to twelve; without one it does.
export function clockFormat(widgets: readonly Widget[]): boolean {
  const clock = widgets.find((widget) => widget.type === "clock");
  return clock?.type !== "clock" || clock.format === "12h";
}

// "7:52" and "am", the way the wall's clock writes the time.
export function timeParts(at: number, hour12: boolean): { digits: string; period: string } {
  const parts = new Intl.DateTimeFormat([], { hour: "numeric", minute: "2-digit", hour12 }).formatToParts(at);
  const period = parts.find((part) => part.type === "dayPeriod")?.value.toLowerCase() ?? "";
  const digits = parts.filter((part) => part.type !== "dayPeriod").map((part) => part.value).join("").trim();
  return { digits, period };
}

export function timeOf(at: number, hour12: boolean): string {
  const { digits, period } = timeParts(at, hour12);
  return period ? `${digits} ${period}` : digits;
}

export type Agenda = { events: { id: string; title: string; when: string; past: boolean }[]; more: number };

// The day's events for the page, at most `most` of them. When there are too
// many, the ones already over go first.
export function agendaOf(events: readonly CalendarEvent[], day: string, now: number, hour12: boolean, most = 5): Agenda {
  const from = dateOf(day).getTime();
  const to = dateOf(day, 1).getTime();
  const seen = new Set<string>();
  const all = events
    .filter((event) => {
      const key = `${event.title}\n${event.start}`;
      // An event in two calendars shows once.
      if (seen.has(key) || startMs(event) >= to || endMs(event) <= from) return false;
      return seen.add(key);
    })
    .sort((a, b) => Number(b.allDay) - Number(a.allDay) || startMs(a) - startMs(b))
    .map((event) => ({ id: `${event.id} ${event.start}`, title: event.title, when: event.allDay || (startMs(event) <= from && endMs(event) >= to) ? "All day" : timeOf(startMs(event), hour12), past: endMs(event) <= now }));
  let over = Math.max(0, all.length - most);
  const shown = all.filter((event) => !(event.past && over > 0 && over--)).slice(0, most);
  return { events: shown, more: all.length - shown.length };
}

const SNOW = [71, 73, 75, 77, 85, 86];
const wet = (code: number) => code >= 51;

// "34° and clear, 41° by 3 pm.", anything on the way, and the sun's times
// that are still to come.
export function outsideLines(weather: WeatherData | null, place: Place | null, now: number, hour12: boolean): string[] {
  const lines: string[] = [];
  const hourOf = (at: number) => timeOf(at, hour12).replace(":00 ", " ");
  if (weather) {
    const midnight = new Date(now).setHours(24, 0, 0, 0);
    const ahead = weather.hours.filter((hour) => Date.parse(hour.at) > now && Date.parse(hour.at) < midnight);
    const peak = ahead.reduce<(typeof ahead)[number] | null>((best, hour) => (best === null || hour.temp > best.temp ? hour : best), null);
    const rising = peak !== null && peak.temp >= weather.now.temp + 3 ? `, ${peak.temp}° by ${hourOf(Date.parse(peak.at))}` : "";
    lines.push(`${weather.now.temp}° and ${condition(weather.now.code).words.toLowerCase()}${rising}.`);
    const coming = wet(weather.now.code) ? undefined : ahead.find((hour) => hour.rain >= 50 && wet(hour.code));
    if (coming) {
      // Open-Meteo gives the rain of the hour leading up to each time.
      const from = Date.parse(coming.at) - 3_600_000;
      lines.push(`${SNOW.includes(coming.code) ? "Snow" : "Rain"} likely ${from > now ? `from ${hourOf(from)}` : "within the hour"}.`);
    }
  }
  const sun = place ? sunTimes(now, place) : null;
  if (sun && now < sun.rise) lines.push(`Sunrise at ${timeOf(sun.rise, hour12)}, sunset at ${timeOf(sun.set, hour12)}.`);
  else if (sun && now < sun.set) lines.push(`Sunset at ${timeOf(sun.set, hour12)}.`);
  return lines;
}

// How a page's corrections land once Claude has read it: one after another
// from the top, quicker when there are many, and a moment at the end to see
// the page whole.
export const MEND_LEAD = 700;
const MEND_GAP = 480;
const MEND_MOST = 4000;
const MEND_REST = 1700;

export const mendGap = (count: number): number => (count < 2 ? 0 : Math.min(MEND_GAP, MEND_MOST / (count - 1)));
export const mendTime = (count: number): number => MEND_LEAD + mendGap(count) * Math.max(0, count - 1) + MEND_REST;
