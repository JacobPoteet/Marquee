import { afterEach, describe, expect, it, vi } from "vitest";
import { parseConfig } from "../../server/config.ts";
import { WidgetRuntime } from "../../server/runtime.ts";
import type { WidgetOf } from "../schemas.ts";
import type { Span } from "./outlook.ts";
import { habitsProvider, type HabitSource } from "./provider.ts";
import { nothingSaid, nudgeOf, type Asking, type Said } from "./reminders.ts";
import { habitId, type HabitsData, type Outing } from "./schema.ts";
import { addDays, fullDays, standing } from "./streak.ts";
import { bowOf, fullLine, streakLine } from "./words.ts";

const TODAY = "2026-12-28";
// Days ago, 0 being today.
const ago = (...days: number[]) => new Set(days.map((n) => addDays(TODAY, -n)));
const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe("streaks", () => {
  it("counts the days done, and today only once it is", () => {
    expect(standing(ago(...run(1, 5)), TODAY)).toMatchObject({ streak: 5, best: 5, atRisk: false, missed: false });
    expect(standing(ago(...run(0, 5)), TODAY)).toMatchObject({ streak: 6, best: 6 });
    expect(standing(new Set(), TODAY)).toMatchObject({ streak: 0, best: 0, kept: 0, of: 0, atRisk: false, missed: false });
  });

  it("forgives one missed day without counting it, and ends at two in a row", () => {
    expect(standing(ago(1, 2, 4, 5), TODAY).streak).toBe(4);
    expect(standing(ago(1, 2, 5, 6, 7), TODAY)).toMatchObject({ streak: 2, best: 3 });
  });

  it("knows when today decides it", () => {
    expect(standing(ago(2, 3, 4), TODAY)).toMatchObject({ streak: 3, atRisk: true, missed: true });
    expect(standing(ago(3, 4, 5), TODAY)).toMatchObject({ streak: 0, best: 3, atRisk: false });
  });

  it("shares out the last 28 days since the first, leaving today out until it is done", () => {
    expect(standing(ago(1, 2, 4), TODAY)).toMatchObject({ kept: 3, of: 4 });
    expect(standing(ago(0, 1, 2, 4), TODAY)).toMatchObject({ kept: 4, of: 5 });
    expect(standing(ago(...run(1, 60)), TODAY)).toMatchObject({ kept: 27, of: 27 });
    const { days } = standing(ago(0, 2, 3), TODAY);
    expect(days).toHaveLength(84);
    expect(days.slice(-6)).toBe("--1101");
  });

  it("crosses months, years and clock changes", () => {
    expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
    expect(addDays("2026-03-08", 1)).toBe("2026-03-09");
    expect(standing(new Set(["2026-03-07", "2026-03-08", "2026-03-09"]), "2026-03-09").streak).toBe(3);
  });

  it("counts the days with everything done", () => {
    expect(fullDays([ago(0, 1, 2, 9), ago(1, 2, 3)], TODAY)).toBe(2);
  });
});

const outing = (kind: Outing["kind"]): Outing => ({ kind, at: "", until: null, ends: null, by: null, set: null, feels: null, units: "F", code: null, damp: false });
const at = (time: string) => new Date(2026, 11, 28, ...(time.split(":").map(Number) as [number, number])).getTime();

describe("reminders", () => {
  const plan = { again: 120 * 60_000, quiet: at("20:00") };
  const habit = (id: string, more: Partial<Asking> = {}): Asking => ({ id, done: false, outing: null, outside: false, remind: at("10:00"), ...more });
  const look = (habits: Asking[], said: Said, time: string) => nudgeOf(habits, said, { now: at(time), ...plan })?.habit ?? null;

  it("waits for its hour, comes again after a while, and stops for the evening", () => {
    const said = nothingSaid(TODAY);
    const journal = habit("journal");
    expect(look([journal], said, "9:59")).toBeNull();
    expect(look([journal], said, "10:00")).toBe("journal");
    const first = said.nudge!.key;
    expect(look([journal], said, "11:00")).toBe("journal");
    expect(said.nudge!.key).toBe(first);
    look([journal], said, "12:00");
    expect(said.nudge!.key).not.toBe(first);
    expect(look([journal], said, "20:00")).toBeNull();
  });

  it("brings up one at a time, half an hour apart, the outdoors first", () => {
    const said = nothingSaid(TODAY);
    const all = [habit("journal"), habit("dad"), habit("walk", { outside: true, outing: outing("go") })];
    expect(look(all, said, "10:00")).toBe("walk");
    expect(look(all, said, "10:29")).toBe("walk");
    expect(look(all, said, "10:30")).toBe("journal");
    expect(look(all, said, "11:00")).toBe("dad");
  });

  it("moves on as soon as it is done", () => {
    const said = nothingSaid(TODAY);
    look([habit("journal"), habit("dad")], said, "10:00");
    expect(look([habit("journal", { done: true }), habit("dad")], said, "10:01")).toBe("dad");
    expect(look([habit("journal", { done: true }), habit("dad", { done: true })], said, "10:02")).toBeNull();
  });

  it("holds a walk until its best time, and keeps quiet when it is no weather for one", () => {
    const said = nothingSaid(TODAY);
    for (const kind of ["wait", "stay"] as const) expect(look([habit("walk", { outside: true, outing: outing(kind) })], said, "11:00")).toBeNull();
    expect(look([habit("walk", { outside: true, outing: outing("go") })], said, "13:00")).toBe("walk");
  });

  it("gives the last call once, whatever was said or put off before it", () => {
    const said = nothingSaid(TODAY);
    const walk = (kind: Outing["kind"]) => [habit("walk", { outside: true, outing: outing(kind), remind: at("18:00") }), habit("journal")];
    look(walk("go"), said, "15:30");
    said.later.set("walk", at("16:30"));
    expect(look(walk("last"), said, "15:45")).toBe("walk");
    const key = said.nudge!.key;
    expect(look(walk("last"), said, "16:00")).toBe("walk");
    expect(said.nudge!.key).toBe(key);
    said.later.set("walk", at("17:00"));
    expect(look(walk("last"), said, "16:10")).not.toBe("walk");
  });

  it("says nothing while someone is out, and never for a habit set to off", () => {
    const said = { ...nothingSaid(TODAY), out: { habit: "walk", since: at("11:00") } };
    expect(look([habit("journal")], said, "11:30")).toBeNull();
    expect(look([habit("walk", { remind: null, outside: true, outing: outing("last") })], nothingSaid(TODAY), "16:00")).toBeNull();
  });
});

const yaml = (extra = "") => `
location: { latitude: 40.71, longitude: -74.01 }
pages:
  - name: Home
    widgets:
      - type: habits
        habits:
          - { name: Journal, ticks: timer }
          - { name: Walk, outside: true, remind: "11:00" }
${extra}`;

function config(text: string) {
  const result = parseConfig(text, {});
  if (!result.ok) throw new Error(result.errors.join("; "));
  return result.config;
}

describe("config", () => {
  it("needs only names, stands by, and refuses two of the same", () => {
    const widget = config(`pages: [{ name: Home, widgets: [{ type: habits, habits: [{ name: Stretch }] }] }]`).pages[0]!.widgets[0] as WidgetOf<"habits">;
    expect(widget).toMatchObject({ show: "standby", size: "wide", again: 120, quiet: "20:00", habits: [{ ticks: "hand", outside: false, minutes: 30, remind: "10:00" }] });
    expect(parseConfig(`pages: [{ name: Home, widgets: [{ type: habits, habits: [{ name: Walk }, { name: walk }] }] }]`, {}).ok).toBe(false);
    expect(parseConfig(`pages: [{ name: Home, widgets: [{ type: habits, habits: [{ name: Walk, remind: noon }] }] }]`, {}).ok).toBe(false);
  });

  it("keeps a renamed habit's history under its old name", () => {
    expect(habitId({ name: "Morning pages", was: "Journal" })).toBe(habitId({ name: "journal" }));
    expect(habitId({ name: "Café run!" })).toBe("cafe-run");
    expect(habitId({ name: "散歩" })).toBe("散歩");
  });

  it("parses the commented habits block in config.example once uncommented", async () => {
    const { exampleWithWidget } = await import("../example.ts");
    const result = parseConfig(exampleWithWidget("habits"), {});
    expect(result.ok && result.config.pages[0]!.widgets.some((widget) => widget.type === "habits")).toBe(true);
  });
});

describe("a day on the wall", () => {
  afterEach(() => vi.useRealTimers());

  // The real runtime and director, from the morning on, with snow from 2 pm.
  async function wall(from: string) {
    vi.useFakeTimers({ now: at(from) });
    const done = new Map<string, Set<string>>();
    const listeners = new Set<() => void>();
    let said = nothingSaid(TODAY);
    let finished: number | null = null;
    const source: HabitSource = {
      now: Date.now,
      load: async () => undefined,
      done: (id) => done.get(id) ?? new Set(),
      finished: () => finished,
      said: (day) => (said.day === day ? said : (said = nothingSaid(day))),
      subscribe: (listener) => (listeners.add(listener), () => listeners.delete(listener)),
      dayStart: () => "04:00",
      place: () => ({ latitude: 40.71, longitude: -new Date(at("12:00")).getTimezoneOffset() / 4 }),
      units: () => "F",
      page: () => false,
      busy: () => [],
    };
    const spans: Span[] = Array.from({ length: 24 }, (_, h) => ({ from: at(`${h}:00`), to: at(`${h}:00`) + 3_600_000, feels: h < 10 ? 12 : 33, code: h >= 14 ? 73 : 3, chance: h >= 14 ? 95 : 0, gust: 5 }));
    const runtime = new WidgetRuntime({ habits: habitsProvider(source, async () => spans) });
    runtime.apply(config(yaml()));
    const pass = async (time: string) => vi.advanceTimersByTimeAsync(at(time) - Date.now());
    await vi.advanceTimersByTimeAsync(10_000);
    return {
      runtime,
      pass,
      state: () => runtime.states["0.habits"]!,
      data: () => runtime.states["0.habits"]!.data as HabitsData,
      tick: async (id: string) => {
        done.set(id, new Set([...(done.get(id) ?? []), TODAY]));
        finished = Date.now();
        for (const listener of listeners) listener();
        await vi.advanceTimersByTimeAsync(1_000);
      },
      out: async (habit: string | null) => {
        said.out = habit ? { habit, since: Date.now() } : null;
        for (const listener of listeners) listener();
        await vi.advanceTimersByTimeAsync(30_000);
      },
    };
  }

  it("comes up for the walk while it is dry, holds while someone is out, and rests when all is done", async () => {
    const { runtime, pass, state, data, tick, out } = await wall("8:00");
    expect(data().habits[1]!.outing).toMatchObject({ kind: "wait", ends: "snow" });
    expect(data().nudge).toBeNull();

    await pass("10:02");
    expect(data().nudge?.habit).toBe("journal");
    expect(state().turn).toBe("new");
    await tick("journal");
    expect(data().nudge).toBeNull();

    await pass("11:02");
    expect(data().nudge?.habit).toBe("walk");
    expect(state().turn).toBe("new");

    await out("walk");
    expect(data()).toMatchObject({ nudge: null, out: { habit: "walk" } });
    await pass("11:50");
    expect(state().level).toBe("active");

    await out(null);
    await tick("walk");
    expect(data()).toMatchObject({ full: 1, nudge: null });
    expect(data().habits.every((habit) => habit.done && habit.streak === 1)).toBe(true);
    // Up for its bow, then gone until one hour in three.
    await pass("14:30");
    expect(state().turn).toBeUndefined();
    await pass("15:45");
    expect(state().turn).toBe("turn");
    runtime.close();
  });

  it("raises a reminder already due as Marquee starts, and starts afresh the next day", async () => {
    const { runtime, pass, state, data, tick } = await wall("12:55");
    expect(data().nudge?.habit).toBe("walk");
    expect(state().turn).toBe("new");
    await tick("walk");
    await pass("24:00");
    expect(data().day).toBe(TODAY);
    expect(data().habits[1]).toMatchObject({ done: true, outing: null });
    await pass("28:01");
    expect(data().day).toBe(addDays(TODAY, 1));
    expect(data().habits.map((habit) => habit.done)).toEqual([false, false]);
    expect(data().habits[1]!.streak).toBe(1);
    runtime.close();
  });
});

describe("words", () => {
  it("talks a streak up without scolding", () => {
    const habit = { id: "", name: "", ticks: "hand" as const, done: false, missed: false, kept: 0, of: 0, days: "", outing: null, best: 0, streak: 0, atRisk: false };
    expect(streakLine(habit)).toBe("A good day to start.");
    expect(streakLine({ ...habit, best: 12 })).toBe("A good day to start again.");
    expect(streakLine({ ...habit, streak: 12 })).toBe("12 days so far. Make it 13.");
    expect(streakLine({ ...habit, streak: 12, atRisk: true })).toBe("You missed yesterday. Today keeps your 12 days.");
    expect(bowOf(TODAY, 3)).toMatch(/^All three done\. /);
    expect(bowOf(TODAY, 3)).toBe(bowOf(TODAY, 3));
    expect([fullLine(1), fullLine(5), fullLine(7)]).toEqual(["A full day.", "Five full days out of the last seven.", "Every day this week."]);
  });
});
