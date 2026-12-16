import { describe, expect, it } from "vitest";
import { frameAt, isNight, phaseOfAltitude, sunDay, sunPhase, sunTimes } from "./sun.ts";
import { scheduleOf, slotAt } from "./wallpaper.ts";

const pittsburgh = { latitude: 40.44, longitude: -79.99 };
const minutes = (ms: number) => ms / 60_000;

describe("sunTimes", () => {
  it("finds a December sunrise and sunset in Pittsburgh within a few minutes", () => {
    // NOAA: 7:35 and 16:56 EST on 15 December 2026, so 12:35 and 21:56 UTC.
    const times = sunTimes(Date.UTC(2026, 11, 15, 17), pittsburgh)!;
    expect(Math.abs(minutes(times.rise - Date.UTC(2026, 11, 15, 12, 35)))).toBeLessThan(4);
    expect(Math.abs(minutes(times.set - Date.UTC(2026, 11, 15, 21, 56)))).toBeLessThan(4);
  });

  it("has none in a polar night", () => {
    expect(sunTimes(Date.UTC(2026, 11, 21, 12), { latitude: 78.2, longitude: 15.6 })).toBeNull();
  });
});

describe("sunPhase", () => {
  const times = sunTimes(Date.UTC(2026, 11, 15, 17), pittsburgh)!;

  it("is 0.25 at sunrise, 0.5 halfway through the day and 0.75 at sunset", () => {
    expect(sunPhase(times.rise, pittsburgh)).toBeCloseTo(0.25, 3);
    expect(sunPhase((times.rise + times.set) / 2, pittsburgh)).toBeCloseTo(0.5, 3);
    expect(sunPhase(times.set + 1, pittsburgh)).toBeCloseTo(0.75, 3);
  });

  it("runs through the night from sunset to the next sunrise", () => {
    const late = sunPhase(Date.UTC(2026, 11, 16, 3), pittsburgh);
    const early = sunPhase(Date.UTC(2026, 11, 16, 10), pittsburgh);
    expect(isNight(late) && isNight(early)).toBe(true);
    expect(late).toBeGreaterThan(0.75);
    expect(early).toBeLessThan(0.25);
  });
});

describe("frameAt", () => {
  it("holds each frame until the next one's phase, wrapping past midnight", () => {
    const phases = [0.2, 0.4, 0.75, 0.9];
    expect(frameAt(phases, 0.3)).toBe(0);
    expect(frameAt(phases, 0.8)).toBe(2);
    expect(frameAt(phases, 0.1)).toBe(3);
    expect(frameAt([], 0.5)).toBe(-1);
  });
});

describe("phaseOfAltitude", () => {
  it("puts a rising sun on the horizon at sunrise and a setting one at sunset", () => {
    expect(phaseOfAltitude(0, 90)).toBeCloseTo(0.25, 2);
    expect(phaseOfAltitude(0, 270)).toBeCloseTo(0.75, 2);
    expect(phaseOfAltitude(50, 180)).toBeCloseTo(0.5, 1);
  });
});

describe("sunDay", () => {
  it("turns a phase back into the clock time sunPhase reads it from", () => {
    const now = Date.UTC(2026, 11, 15, 17);
    const day = sunDay(now, pittsburgh)!;
    expect(day.at(0.25)).toBe(day.rise);
    expect(day.at(0.75)).toBe(day.set);
    for (const phase of [0.05, 0.3, 0.6, 0.9]) expect(sunPhase(day.at(phase), pittsburgh)).toBeCloseTo(phase, 3);
  });
});

describe("scheduleOf", () => {
  const now = Date.UTC(2026, 11, 15, 17);
  // 96 frames a quarter hour of the sun's day apart, like Pittsburgh Skyline.
  const frames = Array.from({ length: 96 }, (_, i) => ({ src: `${i}.jpg`, phase: i / 96 }));
  const schedule = scheduleOf({ frames, light: 48, dark: 0 }, pittsburgh, now);

  it("splits the frames between daylight and night and stretches each to fit", () => {
    expect(schedule.day!.frames + schedule.night!.frames).toBe(96);
    expect(schedule.day!.frames).toBe(48);
    // A December day of about 9 h 21 min shared by 48 frames: 11 to 12 min each.
    expect(minutes(schedule.day!.shortest)).toBeGreaterThan(11);
    expect(minutes(schedule.day!.longest)).toBeLessThan(12);
    // The night's 14 h 40 min, give or take, holds each frame longer.
    expect(minutes(schedule.night!.shortest)).toBeGreaterThan(17);
  });

  it("covers one whole sun day with no gaps", () => {
    schedule.slots.slice(1).forEach((slot, i) => expect(slot.start).toBe(schedule.slots[i]!.end));
    const span = schedule.slots.at(-1)!.end - schedule.slots[0]!.start;
    expect(Math.abs(minutes(span) - 24 * 60)).toBeLessThan(5);
  });

  it("finds the frame on screen and when the next takes over, on the wall's own reckoning", () => {
    for (const at of [now, Date.UTC(2026, 11, 16, 5, 30), Date.UTC(2026, 11, 15, 4)]) {
      const found = slotAt(schedule, at)!;
      expect(found.slot.frame).toBe(frames[frameAt(frames.map((frame) => frame.phase), sunPhase(at, pittsburgh))]);
      expect(found.until).toBeGreaterThan(at);
    }
  });

  it("falls back to the clock's day without a place", () => {
    const clock = scheduleOf({ frames: frames.slice(0, 4), light: 0, dark: null }, null, now);
    expect(clock.rise).toBeNull();
    expect(clock.day).toBeNull();
    expect(clock.night!.frames).toBe(4);
  });
});
