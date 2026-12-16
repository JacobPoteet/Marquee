import ICAL from "ical.js";
import type { CalendarEvent } from "./schema.ts";
import { startMs } from "./times.ts";

// Reads an ICS feed with ical.js and lists the events that overlap a window,
// repeats included: a repeat rule's dates, its exceptions and any moved
// instance, each in its own time zone. Cancelled events drop out.

// A series that repeats this many times before the window is given up on.
const MAX_STEPS = 50_000;

export type Parsed = { name: string | null; events: CalendarEvent[] };

export function eventsIn(text: string, calendar: string | undefined, from: Date, to: Date): Parsed {
  const root = new ICAL.Component(ICAL.parse(text));
  for (const zone of root.getAllSubcomponents("vtimezone")) ICAL.TimezoneService.register(zone);
  const own = root.getFirstPropertyValue("x-wr-calname");
  const name = calendar ?? (typeof own === "string" && own.trim() ? own.trim() : null);
  const label = name ?? "Calendar";

  const masters = new Map<string, ICAL.Event>();
  const moved: ICAL.Event[] = [];
  for (const component of root.getAllSubcomponents("vevent")) {
    if (String(component.getFirstPropertyValue("status") ?? "").toUpperCase() === "CANCELLED" && !component.hasProperty("recurrence-id")) continue;
    const event = new ICAL.Event(component);
    if (event.isRecurrenceException()) moved.push(event);
    else masters.set(event.uid, event);
  }
  for (const exception of moved) {
    const master = masters.get(exception.uid);
    if (master) master.relateException(exception);
    else masters.set(`${exception.uid}-${exception.recurrenceId.toString()}`, exception);
  }

  const events: CalendarEvent[] = [];
  const add = (event: ICAL.Event, start: ICAL.Time, end: ICAL.Time, key: string) => {
    const cancelled = String(event.component.getFirstPropertyValue("status") ?? "").toUpperCase() === "CANCELLED";
    if (cancelled) return;
    const allDay = start.isDate;
    const startsAt = start.toJSDate();
    // An all-day event's end is the day after its last, so it ends at that
    // midnight; an event with no end lasts no time, or a day if all-day.
    const endsAt = end.compare(start) > 0 ? end.toJSDate() : new Date(startsAt.getTime() + (allDay ? 86_400_000 : 0));
    if (endsAt <= from || startsAt >= to) return;
    events.push({
      id: key,
      title: event.summary?.trim() || "Busy",
      start: allDay ? dateOf(start) : startsAt.toISOString(),
      end: allDay ? (end.compare(start) > 0 ? dateOf(end) : dateOf(start.clone(), 1)) : endsAt.toISOString(),
      allDay,
      calendar: label,
      location: event.location?.trim() || null,
    });
  };

  for (const [uid, event] of masters) {
    if (!event.isRecurring()) {
      add(event, event.startDate, event.endDate, uid);
      continue;
    }
    const expansion = event.iterator();
    for (let step = 0, next = expansion.next(); next && step < MAX_STEPS; step++, next = expansion.next()) {
      if (next.toJSDate() >= to) break;
      const details = event.getOccurrenceDetails(next);
      add(details.item, details.startDate, details.endDate, `${uid}-${next.toString()}`);
    }
  }
  events.sort((a, b) => startMs(a) - startMs(b) || Number(b.allDay) - Number(a.allDay) || a.title.localeCompare(b.title));
  return { name, events };
}

// YYYY-MM-DD of a date value, `days` later.
function dateOf(time: ICAL.Time, days = 0): string {
  const copy = time.clone();
  if (days) copy.adjust(days, 0, 0, 0);
  return `${copy.year}-${String(copy.month).padStart(2, "0")}-${String(copy.day).padStart(2, "0")}`;
}
