import { describe, expect, it } from "vitest";
import type { Level } from "../widgets/provider.ts";
import type { Place } from "../shared/layout.ts";
import { Director, type Grant, type Room, type Want } from "./director.ts";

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

  describe("turns", () => {
    // A page with a strip of free cells: each guest takes one, or two when its
    // id ends in "w". A guest that has a seat keeps it.
    const strip = (cells: number): Room => (_page, guests) => {
      const seats = new Map<string, Place>();
      const used = new Set<number>();
      const width = (id: string) => (id.endsWith("w") ? 2 : 1);
      const sit = (id: string, col: number) => {
        seats.set(id, { size: width(id) === 2 ? "wide" : "small", col, row: 0 });
        for (let c = col; c < col + width(id); c++) used.add(c);
      };
      for (const [id, { seat, takes }] of guests) if (!takes && seat && seat.col + width(id) <= cells) sit(id, seat.col);
      for (const [id, { takes }] of guests) {
        if (takes || seats.has(id)) continue;
        for (let col = 0; col + width(id) <= cells; col++) {
          if (Array.from({ length: width(id) }, (_, c) => used.has(col + c)).includes(true)) continue;
          sit(id, col);
          break;
        }
      }
      return seats;
    };
    const guest = (more: Partial<Want> = {}): Want => ({ level: "quiet", spotlight: false, standby: [], turn: true, ...more });
    const upOf = (grants: Map<string, Grant>) => Object.fromEntries([...grants].flatMap(([id, g]) => (g.turn ? [[id, g.takes ?? `${g.turn}@${g.seat?.col}`]] : [])));
    // A fixed roll: the wait after each move is 15 * 0.325, just under 5 minutes.
    const make = (atOnce = 3, random = () => 0.5) => new Director({ gap: 20 * S, idle: 0, hold: 0, turns: 0, stay: 15 * MIN, atOnce, random }, 0);
    // Steps every five seconds, as the runtime does, and returns the last grants.
    const run = (director: Director, wants: Map<string, Want>, room: Room, from: number, to: number) => {
      let grants = new Map<string, Grant>();
      for (let t = from; t <= to; t += 5 * S) grants = director.step(wants, t, room);
      return grants;
    };

    it("brings tiles up and takes the oldest down at separate moments, up to the number allowed", () => {
      const director = make(2);
      const wants = new Map([["0.a", guest()], ["0.b", guest()], ["0.c", guest()]]);
      const at = (from: number, to: number) => upOf(run(director, wants, strip(8), from * MIN, to * MIN));
      expect(at(0, 4)).toEqual({ "0.a": "turn@0" });
      expect(at(4, 14)).toEqual({ "0.a": "turn@0", "0.b": "turn@1" });
      // The oldest leaves and nothing takes its place for a while.
      expect(at(14, 15)).toEqual({ "0.b": "turn@1" });
      expect(at(15, 19)).toEqual({ "0.b": "turn@1" });
      expect(at(19, 20)).toEqual({ "0.b": "turn@1", "0.c": "turn@0" });
      expect(at(20, 25)).toEqual({ "0.c": "turn@0" });
      expect(at(25, 30)).toEqual({ "0.a": "turn@1", "0.c": "turn@0" });
    });

    it("makes one move at a time, wanders between one and the number allowed, and leaves room empty", () => {
      // A small seeded generator, so a failure repeats.
      let seed = 7;
      const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
      const director = make(3, random);
      const wants = new Map(["0.a", "0.b", "0.c", "0.d", "0.e"].map((id) => [id, guest()]));
      let before: string[] = [];
      let moved = 0;
      const waits = new Set<number>();
      const seen = new Map<number, number>();
      for (let t = 0; t < 24 * 60 * MIN; t += 5 * S) {
        const up = Object.keys(upOf(director.step(wants, t, strip(8))));
        const changed = [...up.filter((id) => !before.includes(id)), ...before.filter((id) => !up.includes(id))];
        expect(changed.length).toBeLessThanOrEqual(1);
        if (changed.length && t > 0) {
          expect(t - moved).toBeGreaterThanOrEqual(2 * MIN);
          waits.add(t - moved);
          moved = t;
        }
        seen.set(up.length, (seen.get(up.length) ?? 0) + 1);
        before = up;
      }
      expect([...seen.keys()].sort()).toEqual([1, 2, 3]);
      expect(waits.size).toBeGreaterThan(20);
      expect(seen.get(3)!).toBeLessThan(seen.get(1)! + seen.get(2)!);
    });

    it("fills the room with no limit, and takes one down only for the next in line", () => {
      const director = make(Infinity);
      const wants = new Map(["0.a", "0.b", "0.c", "0.d"].map((id) => [id, guest()]));
      expect(Object.keys(upOf(run(director, wants, strip(4), 0, 20 * MIN)))).toHaveLength(4);
      expect(Object.keys(upOf(run(director, wants, strip(4), 20 * MIN, 3 * 60 * MIN)))).toHaveLength(4);
    });

    it("thins out soon after the number allowed goes down", () => {
      const director = make(Infinity);
      const wants = new Map(["0.a", "0.b", "0.c"].map((id) => [id, guest()]));
      expect(Object.keys(upOf(run(director, wants, strip(3), 0, 11 * MIN)))).toHaveLength(3);
      director.options = { gap: 20 * S, idle: 0, hold: 0, turns: 0, stay: 15 * MIN, atOnce: 1, random: () => 0.5 };
      expect(Object.keys(upOf(run(director, wants, strip(3), 11 * MIN, 12 * MIN)))).toEqual(["0.c"]);
    });

    it("has a guest leave for a wide one next in line, and lets nobody smaller in first", () => {
      const director = make(3);
      const wants = new Map([["0.a", guest()], ["0.bw", guest()], ["0.c", guest()]]);
      expect(upOf(run(director, wants, strip(2), 0, 14 * MIN))).toEqual({ "0.a": "turn@0" });
      expect(upOf(run(director, wants, strip(2), 14 * MIN, 15 * MIN))).toEqual({});
      expect(upOf(run(director, wants, strip(2), 15 * MIN, 20 * MIN))).toEqual({ "0.bw": "turn@0" });
    });

    it("counts a busy standby tile, and waits for a turn to end rather than cutting it short", () => {
      const director = make(2);
      const wants = (level: Level) => new Map([["0.a", guest()], ["0.b", guest()], ["0.c", guest({ level, turn: false })]]);
      run(director, wants("quiet"), strip(8), 0, 6 * MIN);
      expect(Object.keys(upOf(run(director, wants("active"), strip(8), 6 * MIN, 14 * MIN)))).toEqual(["0.a", "0.b"]);
      expect(Object.keys(upOf(run(director, wants("active"), strip(8), 14 * MIN, 16 * MIN)))).toEqual(["0.b"]);
    });

    it("lets news up beside a full set, once", () => {
      const director = make(1);
      const wants = (...news: string[]) => new Map(["0.a", "0.b", "0.c"].map((id, i) => [id, guest(news.includes(id) ? { news: i + 1 } : {})]));
      director.step(wants(), 0, strip(8));
      expect(upOf(director.step(wants("0.b"), MIN, strip(8)))).toEqual({ "0.a": "turn@0", "0.b": "new@1" });
      // A second piece takes the place of the turn, not of the first.
      expect(upOf(director.step(wants("0.b", "0.c"), 2 * MIN, strip(8)))).toEqual({ "0.b": "new@1", "0.c": "new@0" });
    });

    it("leaves a tile up past its turn while nobody else needs the room, and takes one down that has nothing to show", () => {
      const director = make();
      const wants = new Map([["0.a", guest()], ["0.b", guest({ turn: false })]]);
      const late = run(director, wants, strip(1), 0, 60 * MIN);
      expect(upOf(late)).toEqual({ "0.a": "turn@0" });
      expect(late.get("0.b")!.next).toBeUndefined();
      expect(upOf(director.step(new Map([["0.a", guest({ turn: false })], ["0.b", guest({ turn: false })]]), 61 * MIN, strip(1)))).toEqual({});
    });

    it("gives everyone a fair share over a day", () => {
      const director = make();
      const ids = ["0.a", "0.b", "0.cw", "0.d", "0.e"];
      const wants = new Map(ids.map((id) => [id, guest()]));
      const time = new Map<string, number>();
      const away = new Map<string, number>();
      const seen = new Map<string, number>();
      for (let t = 0; t < 12 * 60 * MIN; t += 30 * S) {
        for (const [id, g] of director.step(wants, t, strip(3))) {
          if (!g.turn) continue;
          away.set(id, Math.max(away.get(id) ?? 0, t - (seen.get(id) ?? 0)));
          seen.set(id, t);
          time.set(id, (time.get(id) ?? 0) + 30 * S);
        }
      }
      for (const id of ids) {
        expect(time.get(id)! / (12 * 60 * MIN)).toBeGreaterThan(0.25);
        expect(away.get(id)!).toBeLessThanOrEqual(60 * MIN);
      }
    });

    it("puts news up at once for one whole turn, then counts it as told", () => {
      const director = make();
      const wants = (news?: number) => new Map([["0.a", guest()], ["0.b", guest(news === undefined ? {} : { news })]]);
      run(director, wants(), strip(1), 0, 5 * MIN);
      expect(upOf(director.step(wants(1), 5 * MIN + 5 * S, strip(1)))).toEqual({ "0.b": "new@0" });
      // Nothing pushes it out early, and the one it cut short is next.
      expect(upOf(run(director, wants(1), strip(1), 5 * MIN + 10 * S, 20 * MIN))).toEqual({ "0.b": "new@0" });
      expect(upOf(run(director, wants(1), strip(1), 20 * MIN, 21 * MIN))).toEqual({});
      expect(upOf(run(director, wants(1), strip(1), 21 * MIN, 30 * MIN))).toEqual({ "0.a": "turn@0" });
      expect(upOf(director.step(wants(2), 31 * MIN, strip(1)))).toEqual({ "0.b": "new@0" });
    });

    it("shows news from a widget that takes no turns, and takes it down after", () => {
      const director = make();
      const wants = (news?: number) => new Map([["0.a", guest({ turn: false, ...(news && { news }) })]]);
      expect(upOf(director.step(wants(), 0, strip(1)))).toEqual({});
      expect(upOf(director.step(wants(1), MIN, strip(1)))).toEqual({ "0.a": "new@0" });
      expect(upOf(run(director, wants(1), strip(1), MIN, 17 * MIN))).toEqual({});
    });

    it("borrows an idle tile's place when there is no free room, and gives it back for as long", () => {
      const director = make();
      const lender: Want = { level: "quiet", spotlight: false, idle: true };
      const wants = new Map([["0.t", lender], ["0.a", guest({ standby: ["0.t"] })]]);
      expect(upOf(director.step(wants, 0, strip(0)))).toEqual({ "0.a": "0.t" });
      expect(upOf(run(director, wants, strip(0), 5 * S, 15 * MIN))).toEqual({});
      expect(upOf(run(director, wants, strip(0), 15 * MIN, 29 * MIN))).toEqual({});
      expect(upOf(run(director, wants, strip(0), 29 * MIN, 30 * MIN))).toEqual({ "0.a": "0.t" });
      // The tile has something to show again, so it comes straight back.
      expect(upOf(director.step(new Map([["0.t", want("quiet")], ["0.a", guest({ standby: ["0.t"] })]]), 31 * MIN, strip(0)))).toEqual({});
    });

    it("makes way when the room goes, and is first back", () => {
      const director = make();
      const wants = new Map([["0.a", guest()], ["0.b", guest()]]);
      run(director, wants, strip(1), 0, 5 * MIN);
      expect(upOf(director.step(wants, 6 * MIN, strip(0)))).toEqual({});
      expect(upOf(run(director, wants, strip(1), 7 * MIN, 11 * MIN))).toEqual({ "0.a": "turn@0" });
    });

    it("becomes a busy tile when something happens on it, and goes to the back of the line after", () => {
      const director = make();
      const wants = (level: Level) => new Map([["0.a", guest({ level })], ["0.b", guest()]]);
      director.step(wants("quiet"), 0, strip(1));
      const busy = director.step(wants("active"), 30 * S, strip(1));
      expect(busy.get("0.a")).toMatchObject({ level: "active" });
      expect(busy.get("0.a")!.turn).toBeUndefined();
      expect(upOf(run(director, wants("quiet"), strip(1), 2 * MIN, 7 * MIN))).toEqual({ "0.b": "turn@0" });
    });
  });
});
