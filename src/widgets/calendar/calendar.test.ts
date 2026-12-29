import { afterEach, describe, expect, it, vi } from "vitest";
import { parseConfig } from "../../server/config.ts";
import { exampleWithWidget } from "../example.ts";
import type { WidgetOf } from "../schemas.ts";
import { eventsIn } from "./ics.ts";
import { calendarProvider, starting } from "./provider.ts";
import type { CalendarData, CalendarEvent } from "./schema.ts";
import { upcoming } from "./times.ts";
import { calendarLine } from "./View.tsx";
import type { Widget, WidgetState } from "../../shared/schema.ts";

const MIN = 60_000;

const feed = (events: string) =>
  [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Test//EN",
    "X-WR-CALNAME:Family",
    "BEGIN:VTIMEZONE",
    "TZID:America/New_York",
    "BEGIN:STANDARD",
    "DTSTART:19701101T020000",
    "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU",
    "TZOFFSETFROM:-0400",
    "TZOFFSETTO:-0500",
    "END:STANDARD",
    "BEGIN:DAYLIGHT",
    "DTSTART:19700308T020000",
    "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU",
    "TZOFFSETFROM:-0500",
    "TZOFFSETTO:-0400",
    "END:DAYLIGHT",
    "END:VTIMEZONE",
    events.trim(),
    "END:VCALENDAR",
  ].join("\r\n");

const ics = feed(`
BEGIN:VEVENT
UID:dentist
DTSTART;TZID=America/New_York:20261216T093000
DTEND;TZID=America/New_York:20261216T103000
SUMMARY:Dentist
LOCATION:Main St
END:VEVENT
BEGIN:VEVENT
UID:holiday
DTSTART;VALUE=DATE:20261217
DTEND;VALUE=DATE:20261218
SUMMARY:Office closed
END:VEVENT
BEGIN:VEVENT
UID:standup
DTSTART;TZID=America/New_York:20251201T090000
DTEND;TZID=America/New_York:20251201T091500
RRULE:FREQ=DAILY
EXDATE;TZID=America/New_York:20261217T090000
SUMMARY:Standup
END:VEVENT
BEGIN:VEVENT
UID:standup
RECURRENCE-ID;TZID=America/New_York:20261218T090000
DTSTART;TZID=America/New_York:20261218T110000
DTEND;TZID=America/New_York:20261218T111500
SUMMARY:Standup (moved)
END:VEVENT
BEGIN:VEVENT
UID:standup
RECURRENCE-ID;TZID=America/New_York:20261216T090000
DTSTART;TZID=America/New_York:20261216T090000
DTEND;TZID=America/New_York:20261216T091500
STATUS:CANCELLED
SUMMARY:Standup
END:VEVENT
BEGIN:VEVENT
UID:gone
DTSTART:20261216T150000Z
DTEND:20261216T160000Z
STATUS:CANCELLED
SUMMARY:Called off
END:VEVENT
BEGIN:VEVENT
UID:later
DTSTART:20261230T150000Z
DTEND:20261230T160000Z
SUMMARY:Too far ahead
END:VEVENT
`);

const FROM = new Date("2026-12-16T05:00:00Z");
const TO = new Date("2026-12-19T05:00:00Z");

describe("eventsIn", () => {
  const { name, events } = eventsIn(ics, undefined, FROM, TO);
  const titles = events.map((e) => `${e.title}@${e.start}`);

  it("takes the calendar's own name, and keeps the event's time zone", () => {
    expect(name).toBe("Family");
    expect(events.find((e) => e.title === "Dentist")).toMatchObject({ start: "2026-12-16T14:30:00.000Z", end: "2026-12-16T15:30:00.000Z", location: "Main St", calendar: "Family", allDay: false });
  });

  it("keeps an all-day event as dates, its end the day after", () => {
    expect(events.find((e) => e.title === "Office closed")).toMatchObject({ start: "2026-12-17", end: "2026-12-18", allDay: true });
  });

  it("expands a repeat, skipping its EXDATE and its cancelled day, and moves a moved instance", () => {
    expect(titles.filter((t) => t.startsWith("Standup"))).toEqual(["Standup (moved)@2026-12-18T16:00:00.000Z"]);
  });

  it("drops cancelled events and those outside the window", () => {
    expect(titles.some((t) => t.startsWith("Called off") || t.startsWith("Too far"))).toBe(false);
  });

  it("lets the config's name win over the feed's", () => {
    expect(eventsIn(ics, "Home", FROM, TO).events[0]!.calendar).toBe("Home");
  });
});

const event = (start: string, end: string, allDay = false): CalendarEvent => ({ id: start, title: "x", start, end, allDay, calendar: "Home", location: null });

describe("levels", () => {
  const widget = { soon: 15 };
  const at = Date.parse("2026-12-16T14:30:00Z");

  it("grows from `soon` minutes before a timed event to ten minutes after it starts", () => {
    const meeting = event("2026-12-16T14:30:00Z", "2026-12-16T15:30:00Z");
    expect(starting(widget, meeting, at - 16 * MIN)).toBe(false);
    expect(starting(widget, meeting, at - 15 * MIN)).toBe(true);
    expect(starting(widget, meeting, at + 9 * MIN)).toBe(true);
    expect(starting(widget, meeting, at + 10 * MIN)).toBe(false);
    expect(starting({ soon: 0 }, meeting, at)).toBe(false);
    expect(starting(widget, event("2026-12-16", "2026-12-17", true), at)).toBe(false);
  });

  it("is idle with nothing on and nothing timed in the next twelve hours", () => {
    const idle = (events: CalendarEvent[]) => calendarProvider.idle!({} as WidgetOf<"calendar">, { events, failed: [] }, at);
    expect(idle([])).toBe(true);
    expect(idle([event("2026-12-17T14:30:00Z", "2026-12-17T15:30:00Z")])).toBe(true);
    expect(idle([event("2026-12-16T20:00:00Z", "2026-12-16T21:00:00Z")])).toBe(false);
    expect(idle([event("2026-12-16T14:00:00Z", "2026-12-16T15:00:00Z")])).toBe(false);
  });
});

describe("standby", () => {
  // Local times, so the test reads the same in any time zone.
  const now = new Date(2026, 11, 16, 9, 0).getTime();
  const local = (day: number, hour: number) => new Date(2026, 11, day, hour).toISOString();
  const lunch = event(local(16, 12), local(16, 13));
  const yesterday = event(local(15, 12), local(15, 13));
  const saturday = event("2026-12-19", "2026-12-20", true);
  const level = (show: "standby" | "always", events: CalendarEvent[]) =>
    calendarProvider.activity!.level({ show, days: 3, soon: 15 } as WidgetOf<"calendar">, { events, failed: [] }, now);

  it("counts what is still to come in the calendar's days, the day it ends on excluded", () => {
    expect(upcoming([yesterday, lunch, saturday], 3, now)).toEqual([lunch]);
    expect(upcoming([yesterday, lunch, saturday], 4, now)).toEqual([lunch, saturday]);
    expect(upcoming([lunch], 1, new Date(2026, 11, 16, 13, 30).getTime())).toEqual([]);
  });

  it("is worth a turn while anything is coming up, and busy only as an event starts", () => {
    const turn = (events: CalendarEvent[]) => calendarProvider.turn!({ days: 3 } as WidgetOf<"calendar">, { events, failed: [] }, now);
    expect(turn([lunch])).toBe(true);
    expect(turn([yesterday, saturday])).toBe(false);
    const starting = event(local(16, 9), local(16, 10));
    for (const show of ["standby", "always"] as const) {
      expect(level(show, [lunch])).toBe("quiet");
      expect(level(show, [starting])).toBe("active");
    }
    const grow = (show: "standby" | "always") => calendarProvider.activity!.grow!({ show, size: "tall" } as WidgetOf<"calendar">, { events: [starting], failed: [] });
    expect(grow("standby")).toBe("tall");
    expect(grow("always")).toBeUndefined();
  });

  it("counts only timed events in the next twelve hours as news, and says nothing while a feed is down", () => {
    const loud = (events: CalendarEvent[], failed: string[] = []) =>
      calendarProvider.news!({ days: 3 } as WidgetOf<"calendar">, { events, failed }, now)?.filter((item) => !item.quiet).length;
    expect(loud([lunch])).toBe(1);
    expect(loud([yesterday, saturday, event("2026-12-16", "2026-12-17", true), event(local(17, 12), local(17, 13))])).toBe(0);
    expect(loud([lunch], ["Work"])).toBeUndefined();
    // A moved event is new again.
    const key = (e: CalendarEvent) => calendarProvider.news!({ days: 3 } as WidgetOf<"calendar">, { events: [e], failed: [] }, now)![0]!.key;
    expect(key({ ...lunch, start: local(16, 14) })).not.toBe(key(lunch));
  });

  it("puts Nothing on under the clock's date while the standby calendar has nothing coming up", () => {
    const widgets = [{ id: "0.clock", type: "clock" }, { id: "0.calendar", type: "calendar", show: "standby", days: 3 }] as Widget[];
    const state = (events: CalendarEvent[]): Record<string, WidgetState> => ({ "0.calendar": { status: "ok", data: { events, failed: [] } } as WidgetState });
    expect(calendarLine(widgets, state([yesterday, saturday]), now)).toBe("Nothing on in the next 3 days");
    expect(calendarLine(widgets, state([lunch]), now)).toBeNull();
    expect(calendarLine(widgets, {}, now)).toBeNull();
    const always = [{ id: "0.clock", type: "clock" }, { id: "0.calendar", type: "calendar", show: "always", days: 3 }] as Widget[];
    expect(calendarLine(always, state([]), now)).toBeNull();
  });
});

describe("calendarProvider", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const widget = (calendars: string): WidgetOf<"calendar"> => {
    const result = parseConfig(`pages: [{ name: Home, widgets: [{ type: calendar, calendars: ${calendars} }] }]`, { CAL: "webcal://cal.example/secret-token/basic.ics" });
    if (!result.ok) throw new Error(result.errors.join("; "));
    return result.config.pages[0]!.widgets[0] as WidgetOf<"calendar">;
  };

  it("reads webcal addresses over HTTPS, and names a feed that failed while the rest carry on", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-12-16T12:00:00Z"), toFake: ["Date"] });
    const fetch = vi.fn(async (url: string) => (url.includes("secret-token") ? new Response(ics) : new Response("nope", { status: 404 })));
    vi.stubGlobal("fetch", fetch);
    const data = (await calendarProvider.fetch(widget(`[{ url: "\${CAL}" }, { name: Work, url: "https://cal.example/missing.ics" }]`), AbortSignal.timeout(1000), new Map())) as CalendarData;
    expect(fetch.mock.calls[0]![0]).toBe("https://cal.example/secret-token/basic.ics");
    expect(data.failed).toEqual(["Work"]);
    expect(data.events.map((e) => e.title)).toContain("Dentist");
  });

  it("never puts the address in an error", async () => {
    vi.stubGlobal("fetch", vi.fn());
    const bad = widget(`[{ url: "not a url secret-token" }]`);
    await expect(calendarProvider.fetch(bad, AbortSignal.timeout(1000), new Map())).rejects.toThrow("A calendar's address is not a web address");
  });

  it("refuses a page that is not an ICS feed", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>sign in</html>")));
    await expect(calendarProvider.fetch(widget(`[{ url: "https://cal.example/x" }]`), AbortSignal.timeout(1000), new Map())).rejects.toThrow("not an ICS feed");
  });
});

describe("config", () => {
  it("strips every feed address from what screens see, written in the file or not", () => {
    const result = parseConfig(`pages: [{ name: Home, widgets: [{ type: calendar, calendars: [{ name: Home, url: "https://cal.example/private.ics" }, { url: "\${CAL}" }] }] }]`, { CAL: "https://x" });
    expect(result.ok).toBe(true);
    if (result.ok) expect(JSON.stringify(result.clientConfig)).not.toMatch(/cal\.example|https:\/\/x/);
  });

  it("loads the example with its calendar uncommented", () => {
    const result = parseConfig(exampleWithWidget("calendar"), { CAL_HOME: "https://cal.example/a.ics" });
    expect(result.ok && result.config.pages[0]!.widgets.some((w) => w.type === "calendar")).toBe(true);
  });
});
