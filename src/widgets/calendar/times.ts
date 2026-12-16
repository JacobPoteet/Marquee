import type { CalendarEvent } from "./schema.ts";

// Event times as both halves read them. Kept apart from ics.ts so the
// browser bundle never pulls in ical.js.

// When an event starts, in ms. An all-day event starts at local midnight.
export function startMs(event: Pick<CalendarEvent, "start" | "allDay">): number {
  return event.allDay ? localDate(event.start).getTime() : Date.parse(event.start);
}

export function endMs(event: Pick<CalendarEvent, "end" | "allDay">): number {
  return event.allDay ? localDate(event.end).getTime() : Date.parse(event.end);
}

// A YYYY-MM-DD date at local midnight.
export function localDate(date: string): Date {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return new Date(year, month - 1, day);
}

// Local midnight `days` days after today's: where a calendar's days end.
export function windowEnd(days: number, now: number): number {
  const today = new Date(now);
  return new Date(today.getFullYear(), today.getMonth(), today.getDate() + days).getTime();
}

// The events still to come in a calendar's days, the one on now included.
export function upcoming<E extends Pick<CalendarEvent, "start" | "end" | "allDay">>(events: readonly E[], days: number, now: number): E[] {
  const end = windowEnd(days, now);
  return events.filter((event) => endMs(event) > now && startMs(event) < end);
}

// What follows "Nothing on" when a calendar's days are empty.
export const nothingOn = (days: number) => (days === 1 ? "for the rest of today" : `in the next ${days} days`);
