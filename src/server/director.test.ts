import { describe, expect, it } from "vitest";
import type { Level } from "../widgets/provider.ts";
import { Director, type Want } from "./director.ts";

const S = 1000;
const MIN = 60 * S;
const want = (level: Level, spotlight = false): Want => ({ level, spotlight });
const levelsOf = (grants: Map<string, { level: Level; spotlight: boolean }>) => Object.fromEntries([...grants].map(([id, g]) => [id, g.spotlight ? `${g.level}*` : g.level]));

describe("director", () => {
  it("grants one change at a time, the longest wait first, gap apart", () => {
    const director = new Director({ gap: 20 * S, idle: 0, hold: 0, turns: 0 }, 0);
    expect(levelsOf(director.step(new Map([["0.0", want("active")], ["0.1", want("active")]]), 0))).toEqual({ "0.0": "active", "0.1": "quiet" });
    expect(levelsOf(director.step(new Map([["0.0", want("active")], ["0.1", want("active")]]), 10 * S))).toEqual({ "0.0": "active", "0.1": "quiet" });
    expect(levelsOf(director.step(new Map([["0.0", want("quiet")], ["0.1", want("active")]]), 20 * S))).toEqual({ "0.0": "active", "0.1": "active" });
    // The shrink waits its turn too.
    expect(levelsOf(director.step(new Map([["0.0", want("quiet")], ["0.1", want("active")]]), 30 * S))).toEqual({ "0.0": "active", "0.1": "active" });
    expect(levelsOf(director.step(new Map([["0.0", want("quiet")], ["0.1", want("active")]]), 40 * S))).toEqual({ "0.0": "quiet", "0.1": "active" });
  });

  it("lets an alert skip the line", () => {
    const director = new Director({ gap: 20 * S, idle: 0, hold: 0, turns: 0 }, 0);
    director.step(new Map([["0.0", want("active")], ["0.1", want("quiet")]]), 0);
    expect(levelsOf(director.step(new Map([["0.0", want("active")], ["0.1", want("alert")]]), 1 * S))).toEqual({ "0.0": "active", "0.1": "alert" });
  });

  it("keeps pages apart", () => {
    const director = new Director({ gap: 20 * S, idle: 0, hold: 0, turns: 0 }, 0);
    expect(levelsOf(director.step(new Map([["0.0", want("active")], ["1.0", want("active")]]), 0))).toEqual({ "0.0": "active", "1.0": "active" });
  });

  it("shows off a widget after a still spell, in turn, and puts it back", () => {
    const director = new Director({ gap: 20 * S, idle: 10 * MIN, hold: 2 * MIN, turns: 0 }, 0);
    const wants = new Map([["0.0", want("quiet", true)], ["0.1", want("quiet")], ["0.2", want("quiet", true)]]);
    expect(levelsOf(director.step(wants, 9 * MIN))).toEqual({ "0.0": "quiet", "0.1": "quiet", "0.2": "quiet" });
    expect(levelsOf(director.step(wants, 10 * MIN))).toEqual({ "0.0": "active*", "0.1": "quiet", "0.2": "quiet" });
    expect(levelsOf(director.step(wants, 11 * MIN))).toEqual({ "0.0": "active*", "0.1": "quiet", "0.2": "quiet" });
    expect(levelsOf(director.step(wants, 12 * MIN))).toEqual({ "0.0": "quiet", "0.1": "quiet", "0.2": "quiet" });
    // The next still spell goes to the next widget with something to show.
    expect(levelsOf(director.step(wants, 22 * MIN))).toEqual({ "0.0": "quiet", "0.1": "quiet", "0.2": "active*" });
  });

  it("ends a spotlight when another widget asks to grow, then grows it a gap later", () => {
    const director = new Director({ gap: 20 * S, idle: 10 * MIN, hold: 2 * MIN, turns: 0 }, 0);
    director.step(new Map([["0.0", want("quiet", true)], ["0.1", want("quiet")]]), 10 * MIN);
    const asked = new Map([["0.0", want("quiet", true)], ["0.1", want("active")]]);
    expect(levelsOf(director.step(asked, 10 * MIN + 5 * S))).toEqual({ "0.0": "quiet", "0.1": "quiet" });
    expect(levelsOf(director.step(asked, 10 * MIN + 15 * S))).toEqual({ "0.0": "quiet", "0.1": "quiet" });
    expect(levelsOf(director.step(asked, 10 * MIN + 25 * S))).toEqual({ "0.0": "quiet", "0.1": "active" });
  });

  it("shows off beside a busy tile that holds still, never the busy one, and not at all with idle 0", () => {
    const busy = new Director({ gap: 0, idle: 10 * MIN, hold: 2 * MIN, turns: 0 }, 0);
    busy.step(new Map([["0.0", want("quiet", true)], ["0.1", want("active", true)]]), 0);
    expect(levelsOf(busy.step(new Map([["0.0", want("quiet", true)], ["0.1", want("active", true)]]), 9 * MIN))).toEqual({ "0.0": "quiet", "0.1": "active" });
    expect(levelsOf(busy.step(new Map([["0.0", want("quiet", true)], ["0.1", want("active", true)]]), 10 * MIN))).toEqual({ "0.0": "active*", "0.1": "active" });
    const off = new Director({ gap: 0, idle: 0, hold: 2 * MIN, turns: 0 }, 0);
    expect(levelsOf(off.step(new Map([["0.0", want("quiet", true)]]), 60 * MIN))).toEqual({ "0.0": "quiet" });
  });

  it("ends a spotlight early when its widget has nothing left to show", () => {
    const director = new Director({ gap: 0, idle: 10 * MIN, hold: 2 * MIN, turns: 0 }, 0);
    director.step(new Map([["0.0", want("quiet", true)]]), 10 * MIN);
    expect(levelsOf(director.step(new Map([["0.0", want("quiet", false)]]), 10 * MIN + S))).toEqual({ "0.0": "quiet" });
  });

  describe("in-place turns", () => {
    const inPlace = (level: Level = "quiet", spotlight = true): Want => ({ level, spotlight, inPlace: true });

    it("gives an in-place view a turn every `turns` for `hold`, without a still wall and without growing the tile", () => {
      const director = new Director({ gap: 20 * S, idle: 10 * MIN, hold: 2 * MIN, turns: 8 * MIN }, 0);
      // Another tile keeps changing, which would hold off any spotlight.
      const wants = (other: Level) => new Map([["0.0", inPlace()], ["0.1", want(other)]]);
      director.step(wants("quiet"), 0);
      expect(levelsOf(director.step(wants("active"), 7 * MIN))).toEqual({ "0.0": "quiet", "0.1": "active" });
      expect(levelsOf(director.step(wants("quiet"), 8 * MIN))).toEqual({ "0.0": "quiet*", "0.1": "quiet" });
      expect(levelsOf(director.step(wants("active"), 9 * MIN))).toEqual({ "0.0": "quiet*", "0.1": "active" });
      expect(levelsOf(director.step(wants("active"), 10 * MIN))).toEqual({ "0.0": "quiet", "0.1": "active" });
      expect(levelsOf(director.step(wants("quiet"), 17 * MIN))).toEqual({ "0.0": "quiet", "0.1": "quiet" });
      expect(levelsOf(director.step(wants("quiet"), 18 * MIN))).toEqual({ "0.0": "quiet*", "0.1": "quiet" });
    });

    it("starts two tiles' turns a gap apart, and leaves in-place views out of the still-wall spotlight", () => {
      const director = new Director({ gap: 20 * S, idle: 1 * MIN, hold: 2 * MIN, turns: 8 * MIN }, 0);
      const wants = new Map([["0.0", inPlace()], ["0.1", inPlace()]]);
      director.step(wants, 0);
      expect(levelsOf(director.step(wants, 5 * MIN))).toEqual({ "0.0": "quiet", "0.1": "quiet" });
      expect(levelsOf(director.step(wants, 8 * MIN))).toEqual({ "0.0": "quiet*", "0.1": "quiet" });
      expect(levelsOf(director.step(wants, 8 * MIN + 10 * S))).toEqual({ "0.0": "quiet*", "0.1": "quiet" });
      expect(levelsOf(director.step(wants, 8 * MIN + 20 * S))).toEqual({ "0.0": "quiet*", "0.1": "quiet*" });
    });

    it("ends a turn when the tile gets busy or has nothing left, and gives none with turns off", () => {
      const director = new Director({ gap: 0, idle: 10 * MIN, hold: 2 * MIN, turns: 8 * MIN }, 0);
      director.step(new Map([["0.0", inPlace()]]), 0);
      expect(levelsOf(director.step(new Map([["0.0", inPlace()]]), 8 * MIN))).toEqual({ "0.0": "quiet*" });
      expect(levelsOf(director.step(new Map([["0.0", inPlace("active")]]), 8 * MIN + S))).toEqual({ "0.0": "active" });
      director.step(new Map([["0.0", inPlace()]]), 9 * MIN);
      expect(levelsOf(director.step(new Map([["0.0", inPlace()]]), 16 * MIN + S))).toEqual({ "0.0": "quiet*" });
      expect(levelsOf(director.step(new Map([["0.0", inPlace("quiet", false)]]), 16 * MIN + 2 * S))).toEqual({ "0.0": "quiet" });
      const off = new Director({ gap: 0, idle: 0, hold: 2 * MIN, turns: 0 }, 0);
      off.step(new Map([["0.0", inPlace()]]), 0);
      expect(levelsOf(off.step(new Map([["0.0", inPlace()]]), 60 * MIN))).toEqual({ "0.0": "quiet" });
    });
  });

  it("shows off a standby tile resting on the wall, and leaves it busy afterwards", () => {
    const director = new Director({ gap: 0, idle: 10 * MIN, hold: 2 * MIN, turns: 0 }, 0);
    const resting: Want = { level: "active", spotlight: true, rests: true };
    director.step(new Map([["0.0", resting]]), 0);
    expect(levelsOf(director.step(new Map([["0.0", resting]]), 10 * MIN))).toEqual({ "0.0": "active*" });
    expect(levelsOf(director.step(new Map([["0.0", resting]]), 12 * MIN))).toEqual({ "0.0": "active" });
    // A busy tile that is not resting is never the one shown off.
    const busy = new Director({ gap: 0, idle: 10 * MIN, hold: 2 * MIN, turns: 0 }, 0);
    busy.step(new Map([["0.0", want("active", true)]]), 0);
    expect(levelsOf(busy.step(new Map([["0.0", want("active", true)]]), 10 * MIN))).toEqual({ "0.0": "active" });
  });

  describe("standby", () => {
    const takesOf = (grants: Map<string, { takes?: string }>) => Object.fromEntries([...grants].flatMap(([id, g]) => (g.takes ? [[id, g.takes]] : [])));
    const idle = (level: Level = "quiet"): Want => ({ level, spotlight: false, idle: true });
    const standby = (level: Level, candidates: string[]): Want => ({ level, spotlight: false, standby: candidates });

    it("hands a busy standby widget the first idle tile it may take, and lets it go once quiet", () => {
      const director = new Director({ gap: 0, idle: 0, hold: 0, turns: 0 }, 0);
      const wants = (level: Level) => new Map([["0.0", want("quiet")], ["0.1", idle()], ["0.2", idle()], ["0.3", standby(level, ["0.0", "0.2", "0.1"])]]);
      expect(takesOf(director.step(wants("quiet"), 0))).toEqual({});
      // 0.0 is not idle, so the next in line goes.
      expect(takesOf(director.step(wants("active"), S))).toEqual({ "0.3": "0.2" });
      expect(takesOf(director.step(wants("active"), 2 * S))).toEqual({ "0.3": "0.2" });
      expect(takesOf(director.step(wants("quiet"), 3 * S))).toEqual({});
    });

    it("gives a tile its place back once it stops being idle, and moves the standby widget on", () => {
      const director = new Director({ gap: 0, idle: 0, hold: 0, turns: 0 }, 0);
      const both = new Map([["0.0", idle()], ["0.1", idle()], ["0.2", standby("active", ["0.0", "0.1"])]]);
      expect(takesOf(director.step(both, 0))).toEqual({ "0.2": "0.0" });
      const busy = new Map([["0.0", want("quiet")], ["0.1", idle()], ["0.2", standby("active", ["0.0", "0.1"])]]);
      expect(takesOf(director.step(busy, S))).toEqual({ "0.2": "0.1" });
      const none = new Map([["0.0", want("quiet")], ["0.1", want("quiet")], ["0.2", standby("active", ["0.0", "0.1"])]]);
      expect(takesOf(director.step(none, 2 * S))).toEqual({});
    });

    it("never gives two standby widgets the same tile, nor takes a busy one", () => {
      const director = new Director({ gap: 0, idle: 0, hold: 0, turns: 0 }, 0);
      const wants = new Map([["0.0", idle("active")], ["0.1", idle()], ["0.2", standby("alert", ["0.0", "0.1"])], ["0.3", standby("alert", ["0.0", "0.1"])]]);
      director.step(wants, 0);
      expect(takesOf(director.step(wants, 0))).toEqual({ "0.2": "0.1" });
    });

    it("waits its turn to come onto the wall like any tile that grows", () => {
      const director = new Director({ gap: 20 * S, idle: 0, hold: 0, turns: 0 }, 0);
      director.step(new Map([["0.0", want("active")], ["0.1", idle()], ["0.2", standby("quiet", ["0.1"])]]), 0);
      const wants = new Map([["0.0", want("active")], ["0.1", idle()], ["0.2", standby("active", ["0.1"])]]);
      expect(takesOf(director.step(wants, 5 * S))).toEqual({});
      expect(takesOf(director.step(wants, 20 * S))).toEqual({ "0.2": "0.1" });
    });

    it("never shows off a tile a standby widget has taken", () => {
      const director = new Director({ gap: 0, idle: 10 * MIN, hold: 2 * MIN, turns: 0 }, 0);
      const wants = new Map([["0.0", { ...idle(), spotlight: true }], ["0.1", standby("active", ["0.0"])]]);
      director.step(wants, 0);
      expect(levelsOf(director.step(wants, 20 * MIN))).toEqual({ "0.0": "quiet", "0.1": "active" });
    });
  });
});
