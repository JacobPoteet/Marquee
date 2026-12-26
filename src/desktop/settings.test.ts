import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cameBack, clean, holdsAwake, loadSettings, shown, withinHours } from "./settings.ts";

const at = (time: string) => {
  const date = new Date(2026, 11, 17);
  date.setHours(Number(time.slice(0, 2)), Number(time.slice(3)));
  return date;
};

describe("withinHours", () => {
  it("covers a daytime stretch, from its start up to its end", () => {
    const day = { from: "07:00", to: "23:00" };
    expect(withinHours(day, at("06:59"))).toBe(false);
    expect(withinHours(day, at("07:00"))).toBe(true);
    expect(withinHours(day, at("22:59"))).toBe(true);
    expect(withinHours(day, at("23:00"))).toBe(false);
  });

  it("runs overnight when it starts after it ends", () => {
    const night = { from: "22:00", to: "06:00" };
    expect(withinHours(night, at("23:30"))).toBe(true);
    expect(withinHours(night, at("03:00"))).toBe(true);
    expect(withinHours(night, at("12:00"))).toBe(false);
  });

  it("means all day with the same time at both ends", () => {
    expect(withinHours({ from: "08:00", to: "08:00" }, at("03:00"))).toBe(true);
  });
});

describe("holdsAwake", () => {
  const base = shown(loadSettings(join(tmpdir(), "marquee-missing", "settings.json")));

  it("holds the screen on only when asked, and only inside the hours", () => {
    expect(holdsAwake(base, at("12:00"))).toBe(false);
    expect(holdsAwake({ ...base, keepAwake: true }, at("03:00"))).toBe(true);
    const hours = { ...base, keepAwake: true, awakeHours: { from: "07:00", to: "23:00" } };
    expect(holdsAwake(hours, at("12:00"))).toBe(true);
    expect(holdsAwake(hours, at("03:00"))).toBe(false);
  });
});

describe("cameBack", () => {
  it("tells a restart for an update from someone opening the app", () => {
    const now = Date.UTC(2026, 0, 12, 9);
    expect(cameBack({}, now)).toBe(false);
    expect(cameBack({ restarting: now - 60_000 }, now)).toBe(true);
    // The installer never brought it back, and it was opened by hand later.
    expect(cameBack({ restarting: now - 3_600_000 }, now)).toBe(false);
    expect(cameBack({ restarting: now + 60_000 }, now)).toBe(false);
  });

  it("is kept in settings.json, and out of the page's sight", () => {
    const file = join(mkdtempSync(join(tmpdir(), "marquee-settings-")), "settings.json");
    writeFileSync(file, JSON.stringify({ restarting: 5 }));
    expect(loadSettings(file).restarting).toBe(5);
    expect(shown(loadSettings(file))).not.toHaveProperty("restarting");
  });
});

describe("clean", () => {
  it("keeps known, well formed fields and drops the rest", () => {
    expect(clean({ hideCursor: false, textScale: 1.15, display: { id: 1 }, lastVersion: "9.9.9", junk: 1 })).toEqual({ hideCursor: false, textScale: 1.15 });
    expect(clean({ textScale: 3, fullscreen: "yes", awakeHours: { from: "7am", to: "23:00" } })).toEqual({});
    expect(clean({ dimStrength: 5 })).toEqual({ dimStrength: 0.8 });
    expect(clean({ awakeHours: null })).toEqual({ awakeHours: null });
    expect(clean({ awakeHours: { from: "07:00", to: "23:00", extra: true } })).toEqual({ awakeHours: { from: "07:00", to: "23:00" } });
    expect(clean("nope")).toEqual({});
  });
});

describe("loadSettings", () => {
  it("fills new fields with defaults for a settings.json from an older version", () => {
    const folder = mkdtempSync(join(tmpdir(), "marquee-settings-"));
    const file = join(folder, "settings.json");
    writeFileSync(file, JSON.stringify({ display: { id: 2, label: "LG" }, fullscreen: false, keepAwake: true, startAtLogin: true, lastVersion: "0.5.0" }));
    const settings = loadSettings(file);
    expect(settings).toMatchObject({ display: { id: 2, label: "LG" }, fullscreen: false, keepAwake: true, awakeHours: null, hideCursor: true, textScale: 1, dimAtNight: false, lastVersion: "0.5.0" });
    expect(shown(settings)).not.toHaveProperty("display");
  });
});
