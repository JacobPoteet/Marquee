import { describe, expect, it } from "vitest";
import { dayOf, isDay, nightOf, recapLines, smallHours, type Recap } from "./daily.ts";

const at = (y: number, m: number, d: number, h: number, min = 0) => new Date(y, m - 1, d, h, min).getTime();

describe("dayOf", () => {
  it("turns over at the start of the day, not at midnight", () => {
    expect(dayOf(at(2026, 1, 11, 23, 59), "04:00")).toBe("2026-01-11");
    expect(dayOf(at(2026, 1, 12, 0, 30), "04:00")).toBe("2026-01-11");
    expect(dayOf(at(2026, 1, 12, 3, 59), "04:00")).toBe("2026-01-11");
    expect(dayOf(at(2026, 1, 12, 4, 0), "04:00")).toBe("2026-01-12");
    expect(dayOf(at(2026, 1, 12, 0, 0), "00:00")).toBe("2026-01-12");
  });

  it("goes back over a month, a year and a leap day", () => {
    expect(dayOf(at(2027, 1, 1, 2), "04:00")).toBe("2026-12-31");
    expect(dayOf(at(2028, 3, 1, 2), "04:00")).toBe("2028-02-29");
  });

  it("holds through the days the clocks change", () => {
    // Every half hour of two years: the day never goes back or skips one.
    let last = dayOf(at(2026, 1, 1, 4), "04:00");
    const days = new Set([last]);
    for (let now = at(2026, 1, 1, 4); now < at(2028, 1, 1, 4); now += 30 * 60_000) {
      const day = dayOf(now, "04:00");
      expect(day >= last).toBe(true);
      days.add((last = day));
    }
    expect(days.size).toBe(730);
  });
});

it("knows the small hours", () => {
  expect(smallHours(at(2026, 1, 12, 0, 0), "04:00")).toBe(true);
  expect(smallHours(at(2026, 1, 12, 4, 0), "04:00")).toBe(false);
  expect(smallHours(at(2026, 1, 12, 0, 0), "00:00")).toBe(false);
});

it("takes only real days", () => {
  expect(isDay("2028-02-29")).toBe(true);
  for (const bad of ["2026-02-29", "2026-13-01", "26-1-1", "../x"]) expect(isDay(bad)).toBe(false);
});

it("looks back from 8 pm to 10 am, or to now", () => {
  expect(nightOf("2026-01-12", at(2026, 1, 12, 7))).toEqual({ since: at(2026, 1, 11, 20), until: at(2026, 1, 12, 7) });
  expect(nightOf("2026-01-12", at(2026, 1, 12, 15)).until).toBe(at(2026, 1, 12, 10));
});

describe("recapLines", () => {
  const time = (iso: string) => iso.slice(11, 16);
  const lines = (...recap: Recap[]) => recapLines(recap, time);
  it("says nothing of a quiet night", () => expect(lines()).toEqual([]));

  it("counts what joined the library, and names a title or two", () => {
    expect(lines({ kind: "added", app: "sonarr", title: "Harbor", count: 2 })).toEqual(["Two episodes joined the library: Harbor."]);
    expect(lines({ kind: "added", app: "sonarr", title: "Harbor", count: 1 }, { kind: "added", app: "radarr", title: "Dune", count: 1 })).toEqual(["One episode and one film joined the library: Harbor and Dune."]);
    expect(lines(...["A", "B", "C"].map((title): Recap => ({ kind: "added", app: "radarr", title, count: 1 })))).toEqual(["Three films joined the library."]);
  });

  it("counts rings by doorbell", () => {
    const ring = (camera: string, hour: string): Recap => ({ kind: "ring", camera, at: `2026-01-11T${hour}:00Z` });
    expect(lines(ring("Door", "21:48"))).toEqual(["The doorbell rang at 21:48."]);
    expect(lines(ring("Door", "22:10"), ring("Door", "21:48"))).toEqual(["The doorbell rang twice, last at 22:10."]);
    expect(lines(ring("Front", "21:48"), ring("Side", "21:50"))).toEqual(["Front rang at 21:48.", "Side rang at 21:50."]);
  });

  it("puts a service still down ahead of ones that came back", () => {
    expect(lines({ kind: "down", name: "NAS", from: "2026-01-12T02:10:00Z", to: "2026-01-12T02:20:00Z" }, { kind: "down", name: "Plex", from: "2026-01-12T03:00:00Z", to: null })).toEqual(["Plex has been down since 03:00.", "NAS went down and came back."]);
    expect(lines({ kind: "down", name: "Plex", from: null, to: null })).toEqual(["Plex is down."]);
  });
});
