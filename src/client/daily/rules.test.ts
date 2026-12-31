import { describe, expect, it } from "vitest";
import type { CalendarEvent } from "../../widgets/calendar/schema.ts";
import type { WeatherData } from "../../widgets/weather/location.ts";
import { agendaOf, doneShare, endTimer, isOut, keepGoing, leftOf, mayRing, mendGap, mendTime, newTimer, opensPage, outsideLines, pauseTimer, ringTimer, timeOf, timerWords } from "./rules.ts";

const at = (hour: number, minute = 0, day = 12) => new Date(2026, 0, day, hour, minute).getTime();
const MIN = 60_000;

describe("opensPage", () => {
  const daily = { open: "page", day_start: "04:00" } as const;
  it("opens on the day's first open", () => {
    expect(opensPage({ daily, seen: false, opened: true, now: at(4) })).toBe(true);
    expect(opensPage({ daily, seen: false, opened: true, now: at(23) })).toBe(true);
  });
  it("leaves the wall up after a read, a reload, in the small hours, or when asked to", () => {
    expect(opensPage({ daily, seen: true, opened: true, now: at(8) })).toBe(false);
    expect(opensPage({ daily, seen: false, opened: false, now: at(8) })).toBe(false);
    expect(opensPage({ daily, seen: false, opened: true, now: at(1) })).toBe(false);
    expect(opensPage({ daily: { ...daily, open: "button" }, seen: false, opened: true, now: at(8) })).toBe(false);
  });
});

describe("the writing timer", () => {
  it("counts in whole minutes and says when it is done", () => {
    const timer = newTimer(10, 0);
    expect(timerWords(timer, 0)).toBe("10 minutes left");
    expect(timerWords(timer, 1)).toBe("10 minutes left");
    expect(timerWords(timer, 9 * MIN)).toBe("Last minute");
    // The screen says so only once it has rung.
    expect(timerWords(timer, 11 * MIN)).toBe("Last minute");
    expect(timerWords(ringTimer(timer, 0), 99 * MIN)).toBe("That’s 10 minutes");
    expect(isOut(timer, 10 * MIN - 1)).toBe(false);
    expect(doneShare(timer, 5 * MIN)).toBe(0.5);
    // Long after, say once the PC wakes.
    expect(isOut(timer, 500 * MIN)).toBe(true);
    expect(doneShare(timer, 500 * MIN)).toBe(1);
  });

  it("holds while paused, and goes on from there", () => {
    const paused = pauseTimer(newTimer(10, 0), 4 * MIN);
    expect(leftOf(paused, 99 * MIN)).toBe(6 * MIN);
    const on = pauseTimer(paused, 100 * MIN);
    expect(leftOf(on, 101 * MIN)).toBe(5 * MIN);
  });

  it("waits for a pause in the typing to say the time is up", () => {
    expect(mayRing(100_000, 109_000)).toBe(false);
    expect(mayRing(100_000, 110_000)).toBe(true);
    // Nothing typed at all.
    expect(mayRing(0, 100_000)).toBe(true);
  });

  it("counts up from the end, with what was typed past it, and never moves the sun back", () => {
    const timer = newTimer(10, 0);
    const rung = ringTimer(timer, 12 * MIN);
    expect(timerWords(rung, 30 * MIN)).toBe("That’s 12 minutes");
    // Gone for a while, then on.
    const on = keepGoing(rung, 12 * MIN, 30 * MIN);
    expect(timerWords(on, 30 * MIN)).toBe("12 minutes");
    expect(timerWords(on, 90 * MIN)).toBe("72 minutes");
    expect(isOut(on, 90 * MIN)).toBe(false);
    expect(doneShare(on, 90 * MIN)).toBe(1);
    // Typed on for three minutes before pressing it.
    expect(timerWords(keepGoing(rung, 15 * MIN, 16 * MIN), 16 * MIN)).toBe("15 minutes");
    const paused = pauseTimer(on, 40 * MIN);
    expect(timerWords(paused, 80 * MIN)).toBe("22 minutes");
    expect(timerWords(pauseTimer(paused, 80 * MIN), 81 * MIN)).toBe("23 minutes");
  });

  it("goes on after a save from what was written, and is done again at the next", () => {
    const saved = endTimer(newTimer(10, 0), 4 * MIN);
    expect(saved).toMatchObject({ rung: true, saved: true });
    const on = keepGoing(saved, 4 * MIN, 5 * MIN);
    expect(on).not.toHaveProperty("saved");
    expect(timerWords(on, 7 * MIN)).toBe("6 minutes");
    expect(timerWords(keepGoing(endTimer(newTimer(10, 0), 20_000), 0, MIN), MIN)).toBe("Under a minute");
    const again = endTimer(on, 8 * MIN);
    expect(again).toMatchObject({ rung: true, saved: true, written: 7 * MIN });
    expect(again).not.toHaveProperty("since");
  });
});

describe("agendaOf", () => {
  const event = (title: string, from: number, to: number, more: Partial<CalendarEvent> = {}): CalendarEvent => ({ id: title, title, start: new Date(from).toISOString(), end: new Date(to).toISOString(), allDay: false, calendar: "Home", location: null, ...more });
  const day = "2026-01-12";
  it("lists the day only, all-day events first, and one in two calendars once", () => {
    const events = [event("Dentist", at(13, 30), at(14)), event("Dentist", at(13, 30), at(14), { id: "other", calendar: "Work" }), event("Yesterday", at(9, 0, 11), at(10, 0, 11)), event("Tomorrow", at(0, 0, 13), at(1, 0, 13)), event("Birthday", 0, 0, { allDay: true, start: day, end: "2026-01-13" })];
    expect(agendaOf(events, day, at(8), true).events.map((e) => [e.when, e.title])).toEqual([["All day", "Birthday"], ["1:30 pm", "Dentist"]]);
  });

  it("drops what is over before what is to come when there is too much", () => {
    const events = [7, 8, 9, 10, 11, 12, 13].map((hour) => event(`At ${hour}`, at(hour), at(hour, 30)));
    const { events: shown, more } = agendaOf(events, day, at(9), false, 5);
    expect(shown.map((e) => e.title)).toEqual(["At 9", "At 10", "At 11", "At 12", "At 13"]);
    expect(more).toBe(2);
    expect(agendaOf(events, day, at(20), false, 5).events).toHaveLength(5);
  });
});

describe("outsideLines", () => {
  const hour = (h: number, temp: number, rain = 0, code = 0) => ({ at: new Date(at(h)).toISOString(), temp, code, day: true, rain });
  const weather = (hours: WeatherData["hours"], code = 0) => ({ now: { temp: 34, feels: 30, code, day: true, wind: 0, humidity: 0 }, today: { high: 41, low: 28, rain: 0 }, hours, days: [], units: "F", wind: "mph" }) as WeatherData;
  it("says now, the day's peak and what is on its way", () => {
    expect(outsideLines(weather([hour(9, 35), hour(15, 41), hour(16, 40)]), null, at(8), true)).toEqual(["34° and clear, 41° by 3 pm."]);
    expect(outsideLines(weather([hour(9, 33), hour(14, 34, 70, 61)]), null, at(8), true)).toEqual(["34° and clear.", "Rain likely from 1 pm."]);
    expect(outsideLines(weather([hour(14, 30, 70, 73)]), null, at(8), false)[1]).toBe("Snow likely from 13:00.");
    expect(outsideLines(weather([hour(9, 33, 70, 61)]), null, at(8, 30), true)[1]).toBe("Rain likely within the hour.");
    // It is snowing already.
    expect(outsideLines(weather([hour(14, 30, 70, 73)], 73), null, at(8), true)).toHaveLength(1);
  });

  it("gives only the sun's times still to come", () => {
    // On this machine's own meridian, so the test holds in any time zone.
    const place = { latitude: 40, longitude: -new Date(at(12)).getTimezoneOffset() / 4 };
    expect(outsideLines(null, place, at(4), true)[0]).toMatch(/^Sunrise at .* am, sunset at .* pm\.$/);
    expect(outsideLines(null, place, at(12), true)[0]).toMatch(/^Sunset at .* pm\.$/);
    expect(outsideLines(null, place, at(22), true)).toEqual([]);
  });
});

it("writes the time the way the wall does", () => {
  expect(timeOf(at(16, 5), true)).toBe("4:05 pm");
  expect(timeOf(at(16, 5), false)).toBe("16:05");
});

describe("the corrections", () => {
  it("land at an easy pace, and a page full of them does not drag", () => {
    expect(mendGap(1)).toBe(0);
    expect(mendGap(3)).toBe(480);
    expect(mendTime(1)).toBeLessThan(3000);
    expect(mendTime(200)).toBeLessThan(7000);
    expect(mendTime(200)).toBe(mendTime(50));
  });
});
