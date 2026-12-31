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
   never stretches it. Once its time is up, someone who wants to go on has it
   count up from there, for as long as they like. */

// `endsAt` is null while paused, when `left` holds what is left in ms.
// `counted` says the time ran out and the day has its credit, and `rung` that
// the screen has said so, which waits for a pause in the typing. `saved` says
// a saved page ended it, not the clock. `written` is the ms written by the end.
// Counting up, `written` is what came before `since`, null while paused.
export type Timer = { minutes: number; endsAt: number | null; left: number; rung: boolean; counted?: true; saved?: true; written?: number; since?: number | null };

// How long after the last key the screen may say the time is up.
const STILL_MS = 10_000;

export const newTimer = (minutes: number, now: number): Timer => ({ minutes, endsAt: now + minutes * MIN, left: 0, rung: false });
export const leftOf = (timer: Timer, now: number): number => Math.max(0, timer.endsAt === null ? timer.left : timer.endsAt - now);
export const countsUp = (timer: Timer): boolean => timer.since !== undefined;
export const isPaused = (timer: Timer): boolean => (countsUp(timer) ? timer.since === null : timer.endsAt === null);
// The time ran out, whether or not the screen has said so.
export const isOut = (timer: Timer, now: number): boolean => !countsUp(timer) && leftOf(timer, now) === 0;
export const mayRing = (typedAt: number, now: number): boolean => now - typedAt >= STILL_MS;
// The sun stays where it set while the time counts up.
export const doneShare = (timer: Timer, now: number): number => (countsUp(timer) ? 1 : Math.min(1, Math.max(0, 1 - leftOf(timer, now) / (timer.minutes * MIN))));

export function writtenOf(timer: Timer, now: number): number {
  if (timer.since != null) return (timer.written ?? 0) + now - timer.since;
  return timer.written ?? timer.minutes * MIN - (timer.endsAt === null ? timer.left : timer.endsAt - now);
}

export function pauseTimer(timer: Timer, now: number): Timer {
  if (countsUp(timer)) return { ...timer, written: writtenOf(timer, now), since: timer.since === null ? now : null };
  return timer.endsAt === null ? { ...timer, endsAt: now + timer.left, left: 0 } : { ...timer, endsAt: null, left: leftOf(timer, now) };
}

// The time is up and the screen says so. Typing past the end was writing too;
// a PC that slept past it was not.
export function ringTimer(timer: Timer, typedAt: number): Timer {
  return { ...timer, rung: true, written: writtenOf(timer, Math.max(timer.endsAt ?? 0, typedAt)) };
}

// A saved page ends it, however long was left.
export function endTimer(timer: Timer, now: number): Timer {
  const { since: _since, ...rest } = timer;
  return { ...rest, endsAt: now, left: 0, rung: true, saved: true, written: writtenOf(timer, now) };
}

// On from the end, counting up. What was typed since the screen said the time
// was up counts too.
export function keepGoing(timer: Timer, typedAt: number, now: number): Timer {
  if (countsUp(timer)) return timer.since === null ? pauseTimer(timer, now) : timer;
  const { saved, ...rest } = timer;
  const written = saved || !timer.rung ? writtenOf(timer, now) : ringTimer({ ...timer, written: undefined }, typedAt).written;
  return { ...rest, rung: false, written, since: now };
}

const minutesOf = (count: number) => (count === 0 ? "Under a minute" : count === 1 ? "1 minute" : `${count} minutes`);

export function timerWords(timer: Timer, now: number): string {
  const written = Math.floor(writtenOf(timer, now) / MIN);
  if (countsUp(timer)) return minutesOf(written);
  if (timer.rung) return written === 1 ? "That’s a minute" : `That’s ${written} minutes`;
  const minutes = Math.ceil(leftOf(timer, now) / MIN);
  return minutes <= 1 ? "Last minute" : `${minutes} minutes left`;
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
