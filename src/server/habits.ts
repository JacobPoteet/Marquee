import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { dayOf, isDay } from "../shared/daily.ts";
import { widgetId, type WidgetStates } from "../shared/schema.ts";
import type { Place } from "../shared/sun.ts";
import { placeOf } from "../shared/wallpaper.ts";
import type { CalendarData } from "../widgets/calendar/schema.ts";
import { endMs, startMs } from "../widgets/calendar/times.ts";
import type { Busy } from "../widgets/habits/outing.ts";
import { tickable, type HabitSource } from "../widgets/habits/provider.ts";
import { LATER, nothingSaid, type Said } from "../widgets/habits/reminders.ts";
import { habitId, type Habit, type HabitOp } from "../widgets/habits/schema.ts";
import type { ConfigStore } from "./store.ts";

// The server's half of the habits widget: which days each habit was done,
// kept in habits.json beside dashboard.yaml, and the ticks from the wall. That
// file is the only copy, so a file it cannot read is never written over.

const saved = z.object({ done: z.record(z.string(), z.array(z.string().refine(isDay))) });

// A timed event this long is a shift or a trip, not something that keeps you
// from a walk.
const LONG = 3 * 60 * 60_000;

type Options = {
  // Whether the config is your own. Nothing is written beside the example.
  own?: boolean;
  states?: () => WidgetStates;
  now?: () => number;
};

export class Habits implements HabitSource {
  #store: ConfigStore;
  #own: boolean;
  #states: () => WidgetStates;
  #done = new Map<string, Set<string>>();
  #loaded: Promise<void> | null = null;
  // Writes run one after another, each with everything known by then.
  #writes: Promise<void> = Promise.resolve();
  #listeners = new Set<() => void>();
  #said: Said = nothingSaid("");
  #finished: number | null = null;
  now: () => number;

  constructor(store: ConfigStore, { own = true, states = () => ({}), now = Date.now }: Options = {}) {
    this.#store = store;
    this.#own = own;
    this.#states = states;
    this.now = now;
  }

  load(): Promise<void> {
    this.#loaded ??= this.#read().catch((error: unknown) => {
      // Asked again next time, once someone has seen to the file.
      this.#loaded = null;
      throw error;
    });
    return this.#loaded;
  }

  done(habit: string): ReadonlySet<string> {
    return this.#done.get(habit) ?? NEVER;
  }

  finished(): number | null {
    return this.#finished;
  }

  said(day: string): Said {
    if (this.#said.day !== day) {
      // Someone still out as the day turns has not come back yet.
      this.#said = { ...nothingSaid(day), out: this.#said.out };
      this.#finished = null;
    }
    return this.#said;
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  dayStart(): string {
    return this.#store.config?.daily?.day_start ?? "04:00";
  }

  page(): boolean {
    return this.#store.config?.daily?.enabled === true;
  }

  place(): Place | null {
    return this.#store.config ? placeOf(this.#store.config) : null;
  }

  // As the wall's own clock or weather tile writes it.
  units(): "F" | "C" {
    for (const widget of this.#widgets()) {
      const units = widget.type === "weather" ? widget.units : widget.type === "clock" ? widget.weather?.units : undefined;
      if (units) return units === "celsius" ? "C" : "F";
    }
    return "F";
  }

  busy(): Busy[] {
    const states = this.#states();
    return (this.#store.config?.pages ?? []).flatMap((page, p) =>
      page.widgets.flatMap((widget, w) => {
        const data = widget.type === "calendar" ? (states[widgetId(p, w)]?.data as CalendarData | undefined) : undefined;
        return (data?.events ?? []).filter((event) => !event.allDay).map((event) => ({ from: startMs(event), to: endMs(event) }));
      }),
    ).filter(({ from, to }) => to > from && to - from <= LONG);
  }

  async apply(op: HabitOp): Promise<{ ok: true } | { ok: false; error: string }> {
    try {
      await this.load();
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : "habits.json cannot be read" };
    }
    const today = dayOf(this.now(), this.dayStart());
    const said = this.said(today);
    const all = this.#habits();
    if (op.op === "auto") {
      if (!tickable(op.day, today)) return { ok: false, error: TOO_OLD };
      const ids = all.filter((habit) => habit.ticks === op.by).map(habitId);
      return this.#tick(ids, op.day, true, today);
    }
    if (!all.some((habit) => habitId(habit) === op.habit)) return { ok: false, error: "That habit is not on the wall" };
    if (op.op === "tick") {
      if (!tickable(op.day, today)) return { ok: false, error: TOO_OLD };
      if (said.out?.habit === op.habit) said.out = null;
      return this.#tick([op.habit], op.day, op.done, today);
    }
    if (op.op === "later") {
      said.later.set(op.habit, this.now() + LATER);
      if (said.nudge?.habit === op.habit) said.nudge = null;
    } else {
      said.out = op.out ? { habit: op.habit, since: this.now() } : null;
      if (op.out) said.nudge = null;
    }
    this.#tell();
    return { ok: true };
  }

  async #tick(ids: readonly string[], day: string, done: boolean, today: string): Promise<{ ok: true } | { ok: false; error: string }> {
    const changed = ids.filter((id) => this.done(id).has(day) !== done);
    if (changed.length === 0) return { ok: true };
    const set = (id: string, to: boolean) => {
      const days = new Set(this.done(id));
      if (to) days.add(day);
      else days.delete(day);
      this.#done.set(id, days);
    };
    for (const id of changed) set(id, done);
    if (this.#own) {
      try {
        await (this.#writes = this.#writes.catch(() => undefined).then(() => this.#write()));
      } catch {
        // Not kept, so not shown as kept.
        for (const id of changed) set(id, !done);
        return { ok: false, error: "Marquee could not save habits.json" };
      }
    }
    if (day === today && done) this.#finished = this.now();
    this.#tell();
    return { ok: true };
  }

  #widgets() {
    return (this.#store.config?.pages ?? []).flatMap((page) => page.widgets);
  }

  #habits(): Habit[] {
    return this.#widgets().flatMap((widget) => (widget.type === "habits" && widget.show !== "off" ? widget.habits : []));
  }

  #tell(): void {
    for (const listener of this.#listeners) listener();
  }

  get #file(): string {
    return join(this.#store.dir, "habits.json");
  }

  async #read(): Promise<void> {
    if (!this.#own) return;
    let text: string;
    try {
      text = await readFile(this.#file, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw new Error("habits.json cannot be read");
    }
    let found: z.infer<typeof saved>;
    try {
      found = saved.parse(JSON.parse(text));
    } catch {
      throw new Error("habits.json is damaged. Mend it or move it away");
    }
    this.#done = new Map(Object.entries(found.done).map(([id, days]) => [id, new Set(days)]));
  }

  // Written beside and then moved into place, so a power cut leaves the old
  // file or the new one and never half of either.
  async #write(): Promise<void> {
    const done = Object.fromEntries([...this.#done].map(([id, days]) => [id, [...days].sort()]));
    const beside = `${this.#file}.new`;
    await writeFile(beside, `${JSON.stringify({ done }, null, 1)}\n`, "utf8");
    await rename(beside, this.#file);
  }
}

const NEVER: ReadonlySet<string> = new Set();
const TOO_OLD = "Only today and yesterday can be ticked";
