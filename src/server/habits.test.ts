import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { WidgetStates } from "../shared/schema.ts";
import { habitsProvider } from "../widgets/habits/provider.ts";
import type { HabitsData } from "../widgets/habits/schema.ts";
import { createApp } from "./app.ts";
import { EditGate } from "./edit-gate.ts";
import { Habits } from "./habits.ts";
import { WidgetRuntime } from "./runtime.ts";
import { ConfigStore } from "./store.ts";

const yaml = `pages:
  - name: Home
    widgets:
      - type: habits
        habits:
          - { name: Journal, ticks: timer }
          - { name: Daily reading, ticks: passage }
          - { name: Walk }
`;
const NOON = new Date(2026, 11, 28, 12).getTime();

async function setup({ own = true, gate = EditGate.open(), before = null as string | null, text = yaml, now = NOON, states = undefined as undefined | (() => WidgetStates) } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "marquee-habits-"));
  writeFileSync(join(dir, "dashboard.yaml"), text);
  const file = join(dir, "habits.json");
  if (before !== null) writeFileSync(file, before);
  const store = new ConfigStore(join(dir, "dashboard.yaml"), {});
  await store.reload();
  const clock = { now };
  const habits = new Habits(store, { own, now: () => clock.now, states });
  const runtime = new WidgetRuntime({ habits: habitsProvider(habits) }, () => clock.now);
  runtime.apply(store.config);
  const app = createApp({ store, gate, runtime, habits, version: "test", clientRoot: null });
  const post = (body: unknown) => app.request("/api/habits", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  await settle();
  const state = async () => (await settle(), runtime.states["0.habits"]!);
  const data = async () => (await state()).data as HabitsData;
  const kept = () => (JSON.parse(readFileSync(file, "utf8")) as { done: Record<string, string[]> }).done;
  return { dir, file, habits, runtime, post, state, data, kept, clock };
}

describe("ticking a habit", () => {
  it("keeps it on disk and shows every screen at once", async () => {
    const { runtime, post, data, kept, dir } = await setup();
    expect((await post({ op: "tick", habit: "walk", day: "2026-12-28", done: true })).status).toBe(200);
    expect(kept()).toEqual({ walk: ["2026-12-28"] });
    expect((await data()).habits.map((habit) => habit.done)).toEqual([false, false, true]);
    expect((await post({ op: "tick", habit: "walk", day: "2026-12-28", done: false })).status).toBe(200);
    expect(kept()).toEqual({ walk: [] });
    expect(readdirSync(dir).sort()).toEqual(["dashboard.yaml", "habits.json"]);
    runtime.close();
  });

  it("takes yesterday for one that was forgotten, and no other day", async () => {
    const { runtime, post, data } = await setup({ before: JSON.stringify({ done: { walk: ["2026-12-26"] } }) });
    expect((await data()).habits[2]).toMatchObject({ missed: true, atRisk: true, streak: 1 });
    expect((await post({ op: "tick", habit: "walk", day: "2026-12-27", done: true })).status).toBe(200);
    expect((await data()).habits[2]).toMatchObject({ missed: false, streak: 2 });
    for (const day of ["2026-12-26", "2026-12-29", "nonsense"]) expect((await post({ op: "tick", habit: "walk", day, done: true })).status).toBe(409);
    expect((await post({ op: "tick", habit: "yoga", day: "2026-12-28", done: true })).status).toBe(409);
    expect((await post({ op: "wipe" })).status).toBe(400);
    runtime.close();
  });

  it("ticks what the timer and the passage stand for", async () => {
    const { runtime, post, kept, data } = await setup();
    await post({ op: "auto", by: "timer", day: "2026-12-28" });
    await post({ op: "auto", by: "passage", day: "2026-12-28" });
    expect(kept()).toEqual({ journal: ["2026-12-28"], "daily-reading": ["2026-12-28"] });
    await post({ op: "tick", habit: "walk", day: "2026-12-28", done: true });
    expect(await data()).toMatchObject({ full: 1, finished: new Date(NOON).toISOString() });
    runtime.close();
  });

  it("keeps ticks made together", async () => {
    const { runtime, post, kept } = await setup();
    await Promise.all(["journal", "daily-reading", "walk"].map((habit) => post({ op: "tick", habit, day: "2026-12-28", done: true })));
    expect(Object.keys(kept()).sort()).toEqual(["daily-reading", "journal", "walk"]);
    runtime.close();
  });

  it("remembers someone out, and clears it as they tick it", async () => {
    const { runtime, post, data, clock } = await setup();
    await post({ op: "out", habit: "walk", out: true });
    expect((await data()).out).toEqual({ habit: "walk", since: new Date(NOON).toISOString() });
    clock.now += 40 * 60_000;
    await post({ op: "tick", habit: "walk", day: "2026-12-28", done: true });
    expect((await data()).out).toBeNull();
    runtime.close();
  });

  it("needs the edit code", async () => {
    const { runtime, post, file } = await setup({ gate: new EditGate("a-long-code") });
    expect((await post({ op: "tick", habit: "walk", day: "2026-12-28", done: true })).status).toBe(401);
    expect(existsSync(file)).toBe(false);
    runtime.close();
  });

  it("never writes over a history it cannot read", async () => {
    const { runtime, post, state, file } = await setup({ before: '{"done": {"walk": ["2026-1' });
    expect(await state()).toMatchObject({ status: "error", error: expect.stringContaining("habits.json is damaged") });
    expect((await post({ op: "tick", habit: "walk", day: "2026-12-28", done: true })).status).toBe(409);
    expect(readFileSync(file, "utf8")).toBe('{"done": {"walk": ["2026-1');
    runtime.close();
  });

  it("keeps history for habits that have left the wall", async () => {
    const { runtime, post, kept } = await setup({ before: JSON.stringify({ done: { yoga: ["2025-01-01"] } }) });
    await post({ op: "tick", habit: "walk", day: "2026-12-28", done: true });
    expect(kept()).toEqual({ yoga: ["2025-01-01"], walk: ["2026-12-28"] });
    runtime.close();
  });

  it("writes nothing beside the example", async () => {
    const { runtime, post, data, file } = await setup({ own: false });
    await post({ op: "tick", habit: "walk", day: "2026-12-28", done: true });
    expect((await data()).habits[2]!.done).toBe(true);
    expect(existsSync(file)).toBe(false);
    runtime.close();
  });
});

describe("what the wall knows", () => {
  it("reads the calendar's meetings, but not all-day events or long shifts", async () => {
    const event = (start: number, hours: number, allDay = false) => ({ id: "", title: "", calendar: "", location: null, allDay, start: allDay ? "2026-12-28" : new Date(start).toISOString(), end: allDay ? "2026-12-29" : new Date(start + hours * 3_600_000).toISOString() });
    const text = `${yaml}      - { type: calendar, calendars: [{ url: "https://calendar.example/a.ics" }] }\n      - { type: weather, latitude: 1, longitude: 2, units: celsius }\n`;
    const { habits, runtime } = await setup({ text, states: () => ({ "0.calendar": { status: "ok", every: 1, data: { events: [event(NOON, 1), event(NOON, 8), event(NOON, 24, true)], failed: [] } } }) });
    expect(habits.busy()).toEqual([{ from: NOON, to: NOON + 3_600_000 }]);
    expect([habits.units(), habits.place()]).toEqual(["C", { latitude: 1, longitude: 2 }]);
    runtime.close();
  });
});
