import type { Provider } from "../provider.ts";
import type { WidgetOf } from "../schemas.ts";
import { eventsIn } from "./ics.ts";
import { endMs, startMs, upcoming } from "./times.ts";
import type { CalendarData, CalendarEvent } from "./schema.ts";

type Calendar = WidgetOf<"calendar">;

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
// An event counts as starting for this long after its start.
const STARTING = 10 * MIN;
// With nothing on for this long, the tile is idle.
const IDLE_AHEAD = 12 * 60 * MIN;
// A new event this close is news; a later one waits for the calendar's turn.
const NEWS_AHEAD = 12 * 60 * MIN;

export const calendarProvider: Provider<Calendar> = {
  every: (widget) => widget.every * MIN,
  secret: ["calendars.*.url"],
  keys: [
    {
      path: "calendars.*.url",
      env: "CAL",
      named: true,
      label: "calendar address",
      from: "In Google Calendar, open Settings, pick the calendar, and copy its Secret address in iCal format. Any other calendar's ICS address works too.",
      link: "https://calendar.google.com/calendar/r/settings",
      failed: (data) => ((data as CalendarData).failed.length > 0 ? `No answer from ${(data as CalendarData).failed.join(", ")}` : null),
    },
  ],
  async fetch(widget, signal) {
    // A day either side of the days shown, so a screen in another time zone
    // than the server still finds its own today.
    const now = new Date();
    const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    const to = new Date(from.getTime() + (widget.days + 2) * DAY);
    const results = await Promise.allSettled(widget.calendars.map((feed) => read(feed.url, feed.name, from, to, signal)));
    if (results.every((result) => result.status === "rejected")) throw (results[0] as PromiseRejectedResult).reason;
    const events: CalendarEvent[] = [];
    const failed: string[] = [];
    results.forEach((result, i) => {
      if (result.status === "fulfilled") events.push(...result.value);
      else failed.push(widget.calendars[i]!.name ?? `Calendar ${i + 1}`);
    });
    events.sort((a, b) => startMs(a) - startMs(b) || Number(b.allDay) - Number(a.allDay));
    return { events, failed } satisfies CalendarData;
  },
  // Busy from `soon` minutes before an event to a few minutes after it
  // starts. A standby calendar comes up at its own size for that.
  activity: {
    level: (widget, data, now) => ((data as CalendarData).events.some((event) => starting(widget, event, now)) ? "active" : "quiet"),
    grow: (widget) => (widget.show === "standby" ? widget.size : undefined),
  },
  // On standby, worth a turn while anything is coming up in its days.
  turn: (widget, data, now) => upcoming((data as CalendarData).events, widget.days, now).length > 0,
  // An event added, or moved, to the next twelve hours. The feed is read past
  // the days shown, so one that drifts into them is already known.
  news: (_widget, data, now) => {
    const { events, failed } = data as CalendarData;
    if (failed.length > 0) return null;
    return events.map((event) => ({
      key: `${event.id} ${event.start}`,
      quiet: event.allDay || endMs(event) <= now || startMs(event) > now + NEWS_AHEAD,
    }));
  },
  // Nothing on now and nothing timed in the next twelve hours: a standby
  // widget may have the tile.
  idle: (_widget, data, now) =>
    !(data as CalendarData).events.some((event) => {
      const start = startMs(event);
      const end = endMs(event);
      return event.allDay ? start <= now && now < end : end > now && start < now + IDLE_AHEAD;
    }),
};

// A timed event within its `soon` window.
export function starting(widget: Pick<Calendar, "soon">, event: CalendarEvent, now: number): boolean {
  if (event.allDay || widget.soon <= 0) return false;
  const start = startMs(event);
  return start - widget.soon * MIN <= now && now < start + STARTING;
}

// webcal:// is how calendar apps link a feed; it is plain HTTPS underneath.
// Errors never carry the address.
async function read(url: string, name: string | undefined, from: Date, to: Date, signal: AbortSignal): Promise<CalendarEvent[]> {
  const address = url.replace(/^webcals?:\/\//i, "https://");
  // A bad address would otherwise come back in fetch's own error, and the
  // address is a secret that must not reach the screen.
  if (!URL.canParse(address) || !/^https?:$/.test(new URL(address).protocol)) throw new Error("A calendar's address is not a web address");
  const response = await fetch(address, { signal, headers: { accept: "text/calendar" } });
  if (!response.ok) throw new Error(`The feed answered ${response.status}`);
  const text = await response.text();
  if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error("That address is not an ICS feed");
  return eventsIn(text, name, from, to).events;
}
