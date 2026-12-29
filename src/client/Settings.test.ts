import { describe, expect, it } from "vitest";
import type { Monitor } from "../shared/desktop.ts";
import { mapBox, nightNow, tabsFor } from "./Settings.tsx";

const monitor = (id: number, x: number, y: number, width = 1920, height = 1080): Monitor => ({ id, number: id, label: "", primary: id === 1, current: false, bounds: { x, y, width, height } });

describe("mapBox", () => {
  it("wraps monitors left of and above the main one", () => {
    expect(mapBox([monitor(1, 0, 0), monitor(2, -1080, -400, 1080, 1920)])).toEqual({ x: -1080, y: -400, width: 3000, height: 1920 });
  });
});

describe("nightNow", () => {
  const pittsburgh = { latitude: 40.44, longitude: -79.99 };
  it("follows the sun where the dashboard knows its place", () => {
    // 21:00 UTC on 17 Dec is 4 pm in Pittsburgh, before its 4:55 pm sunset.
    expect(nightNow(Date.UTC(2026, 11, 17, 21), pittsburgh)).toBe(false);
    expect(nightNow(Date.UTC(2026, 11, 17, 23), pittsburgh)).toBe(true);
  });

  it("falls back to 6 pm to 6 am by the clock", () => {
    expect(nightNow(new Date(2026, 11, 17, 12).getTime(), null)).toBe(false);
    expect(nightNow(new Date(2026, 11, 17, 19).getTime(), null)).toBe(true);
    expect(nightNow(new Date(2026, 11, 17, 5).getTime(), null)).toBe(true);
  });
});

describe("tabsFor", () => {
  it("shows only the tabs that have something in them", () => {
    expect(tabsFor({ desktop: true, editable: true, wall: true })).toEqual(["widgets", "wallpaper", "daily", "setup", "screen", "power", "about"]);
    expect(tabsFor({ desktop: false, editable: true, wall: true })).toEqual(["widgets", "wallpaper", "daily", "setup", "about"]);
    expect(tabsFor({ desktop: false, editable: false, wall: true })).toEqual(["wallpaper", "about"]);
    expect(tabsFor({ desktop: true, editable: true, wall: false })).not.toContain("widgets");
  });
});
