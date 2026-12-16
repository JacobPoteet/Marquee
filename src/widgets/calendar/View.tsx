import type { ViewProps } from "../views.ts";
import { useNow } from "../news/View.tsx";
import { endMs, nothingOn, startMs, upcoming } from "./times.ts";
import { widgetId, type Widget, type WidgetStates } from "../../shared/schema.ts";
import type { CalendarData, CalendarEvent } from "./schema.ts";

const DAY = 86_400_000;

// "3 today" beside the tile's name: what is left of today.
export function CalendarSummary({ state }: ViewProps<"calendar">) {
  const data = state?.data as CalendarData | undefined;
  const now = useNow(60_000);
  if (!data) return null;
  const start = midnight(now);
  const left = data.events.filter((event) => !event.allDay && overlaps(event, start, start + DAY) && endMs(event) > now).length;
  return left > 0 ? <span className="cal-summary">{left} today</span> : null;
}

// Today and the days after it, each under its name, timed events by start
// with all-day ones first. An event that has ended leaves; one on now says
// so, and one starting soon counts down. A small tile shows the next event.
export function Calendar({ widget, state }: ViewProps<"calendar">) {
  const data = state?.data as CalendarData | undefined;
  const now = useNow(30_000);
  if (!data) return null;
  const several = new Set(data.events.map((event) => event.calendar)).size > 1;
  const live = data.events.filter((event) => endMs(event) > now);
  const failed = data.failed.length > 0 && <p className="cal-failed">{data.failed.join(" and ")} didn't load</p>;

  if (widget.size === "small") {
    const next = live.find((event) => !event.allDay) ?? live[0];
    return (
      <div className="cal cal-small">
        {next && startMs(next) < midnight(now) + widget.days * DAY ? <Row event={next} now={now} several={several} withDay /> : <Empty days={widget.days} />}
        {failed}
      </div>
    );
  }

  const today = midnight(now);
  const days = Array.from({ length: widget.days }, (_, i) => {
    const start = new Date(today).setDate(new Date(today).getDate() + i);
    const end = new Date(today).setDate(new Date(today).getDate() + i + 1);
    return { start, events: live.filter((event) => overlaps(event, start, end) && (i === 0 || startMs(event) >= start || event.allDay)) };
  });
  // A wide tile is a single row: today, or the next day with anything on.
  const shown = widget.size === "wide" ? [days.find((day) => day.events.length > 0) ?? days[0]!] : days.filter((day, i) => i === 0 || day.events.length > 0);
  if (shown.every((day) => day.events.length === 0)) {
    return (
      <div className="cal">
        <Empty days={widget.days} />
        {failed}
      </div>
    );
  }
  return (
    <div className={`cal cal-${widget.size}`}>
      {shown.map((day) => (
        <section key={day.start} className="cal-day">
          <h3 className="cal-day-name">
            {dayName(day.start, now)}
            <span className="cal-day-date">{new Date(day.start).toLocaleDateString([], { month: "short", day: "numeric" })}</span>
          </h3>
          {day.events.length === 0 ? (
            <p className="cal-clear">Nothing else today</p>
          ) : (
            <ul className="cal-events">
              {day.events.map((event) => (
                <li key={event.id}>
                  <Row event={event} now={now} several={several} />
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
      {failed}
    </div>
  );
}

function Row({ event, now, several, withDay = false }: { event: CalendarEvent; now: number; several: boolean; withDay?: boolean }) {
  const start = startMs(event);
  const on = start <= now && now < endMs(event);
  const minutes = Math.ceil((start - now) / 60_000);
  const soon = !event.allDay && minutes > 0 && minutes <= 60;
  const sub = [several ? event.calendar : null, event.location].filter(Boolean).join(", ");
  return (
    <div className={`cal-event${on && !event.allDay ? " is-on" : ""}${soon ? " is-soon" : ""}`}>
      <span className="cal-when">
        {event.allDay ? <span className="cal-allday">All day</span> : <span className="cal-time">{time(start)}</span>}
        {withDay && <span className="cal-when-day">{dayName(midnight(start), now, true)}</span>}
      </span>
      <span className="cal-what">
        <span className="cal-title">{event.title}</span>
        {(sub || on || soon) && (
          <span className="cal-sub">
            {on && !event.allDay ? <b className="cal-now">Now</b> : soon ? <b className="cal-now">In {minutes} min</b> : null}
            {(on && !event.allDay) || soon ? (sub ? `, ${sub}` : "") : sub}
          </span>
        )}
      </span>
    </div>
  );
}

function Empty({ days }: { days: number }) {
  return (
    <div className="cal-empty">
      <span className="cal-empty-head">Nothing on</span>
      <span className="cal-empty-sub">{nothingOn(days)}</span>
    </div>
  );
}

const overlaps = (event: CalendarEvent, from: number, to: number) => startMs(event) < to && endMs(event) > from;

function midnight(ms: number): number {
  const date = new Date(ms);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

// Today, Tomorrow, then the weekday. Past a week the weekday alone would
// read as this week's, so `dated` adds the date: Thu, Dec 24.
function dayName(start: number, now: number, dated = false): string {
  const days = Math.round((start - midnight(now)) / DAY);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (dated && days >= 7) return new Date(start).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
  return new Date(start).toLocaleDateString([], { weekday: "long" });
}

// The line a clock shows under its date while the page's standby calendar
// has nothing coming up, in place of a tile that says so. Null while the
// calendar has something to show, or has not loaded.
export function calendarLine(widgets: readonly Widget[], states: WidgetStates, page: number, now: number): string | null {
  const calendars = widgets.flatMap((widget, i) => (widget.type === "calendar" && widget.show === "standby" ? [{ widget, state: states[widgetId(page, i)] }] : []));
  if (calendars.length === 0) return null;
  const empty = calendars.every(({ widget, state }) => state?.status === "ok" && upcoming((state.data as CalendarData).events, widget.days, now).length === 0);
  return empty ? `Nothing on ${nothingOn(Math.min(...calendars.map(({ widget }) => widget.days)))}` : null;
}
