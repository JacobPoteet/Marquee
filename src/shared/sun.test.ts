import { describe, expect, it } from "vitest";
import { frameAt, isNight, phaseOfAltitude, sunPhase, sunTimes } from "./sun.ts";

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
