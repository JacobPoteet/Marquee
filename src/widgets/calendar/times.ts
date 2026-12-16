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
