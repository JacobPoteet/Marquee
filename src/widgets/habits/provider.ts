import { dayOf, dateOf, smallHours } from "../../shared/daily.ts";
import { sunTimes, type Place } from "../../shared/sun.ts";
import type { Provider } from "../provider.ts";
import type { WidgetOf } from "../schemas.ts";
import { outingOf, type Busy } from "./outing.ts";
import { outlook, type Span } from "./outlook.ts";
import { nothingSaid, nudgeOf, type Said } from "./reminders.ts";
import { habitId, type HabitsData, type HabitState, type Outing } from "./schema.ts";
import { addDays, fullDays, standing } from "./streak.ts";

type Habits = WidgetOf<"habits">;

const MIN = 60_000;
const HOUR = 60 * MIN;
// The clock moves the advice along, so it is worked out afresh each minute.
// That costs nothing: the forecast is fetched apart from it.
const EVERY = MIN;
const FORECAST = 15 * MIN;
const RETRY = 2 * MIN;
// An older forecast than this is a guess about a different day.
const STALE = 3 * HOUR;
// Nobody is out on a walk this long: they came back and forgot to say so.
const HOME_BY = 4 * HOUR;
// Everything done, the tile stays for this long, then shows one hour in three.
const BOW = 20 * MIN;

// What the provider needs from the server around it: what was done, which the
// server keeps in a file, and what the rest of the wall knows.
export type HabitSource = {
  now: () => number;
  // Fails when the history cannot be read, so the tile says so rather than
  // showing every streak as gone.
  load: () => Promise<void>;
  done: (habit: string) => ReadonlySet<string>;
  // When each habit was ticked today, for how long ago the last one was.
  finished: () => number | null;
  said: (day: string) => Said;
  subscribe: (listener: () => void) => () => void;
  dayStart: () => string;
  place: () => Place | null;
  units: () => "F" | "C";
  page: () => boolean;
  // What the wall's calendars have on.
  busy: () => Busy[];
};

// Stands in where there is no server around it, such as the demo.
const NOWHERE: HabitSource = {
  now: Date.now,
  load: async () => undefined,
  done: () => new Set(),
  finished: () => null,
  said: nothingSaid,
  subscribe: () => () => undefined,
  dayStart: () => "04:00",
  place: () => null,
  units: () => "F",
  page: () => false,
  busy: () => [],
};

type Forecast = { at: number; spans: Span[] };

export function habitsProvider(source: HabitSource = NOWHERE, read: typeof outlook = outlook): Provider<Habits> {
  return {
    every: () => EVERY,
    async fetch(widget, _signal, memory) {
      await source.load();
      const now = source.now();
      const start = source.dayStart();
      const day = dayOf(now, start);
      const at = (time: string) => dateOf(day).setHours(Number(time.slice(0, 2)), Number(time.slice(3)));
      const quiet = at(widget.quiet);
      const said = source.said(day);
      if (said.out && now - said.out.since > HOME_BY) said.out = null;

      const place = source.place();
      const forecast = memory.get("forecast") as Forecast | undefined;
      const spans = forecast && now - forecast.at < STALE ? forecast.spans : [];
      // After midnight, before the day starts, going out is over for the day.
      const outside = place && !smallHours(now, start) ? { place, sun: sunTimes(now, place) } : null;
      const going = (memory.get("going") as Set<string> | undefined) ?? new Set();

      const habits = widget.habits.map((habit): HabitState => {
        const id = habitId(habit);
        const done = source.done(id);
        const outing: Outing | null =
          habit.outside && outside
            ? outingOf({ now, length: habit.minutes * MIN, sun: outside.sun, spans, busy: source.busy(), quiet, units: source.units(), going: going.has(id) })
            : null;
        const { streak, best, atRisk, missed, kept, of, days } = standing(done, day);
        return { id, name: habit.name, ticks: habit.ticks, done: done.has(day), missed, streak, best, atRisk, kept, of, days, outing };
      });
      memory.set("going", new Set(habits.filter((habit) => habit.outing?.kind === "go" || habit.outing?.kind === "last").map((habit) => habit.id)));

      // The runtime takes whatever the first check brings as old news, so a
      // reminder due as Marquee starts waits for the second.
      const settled = memory.get("settled") === true;
      memory.set("settled", true);
      const asking = widget.habits.map((habit, i) => ({ id: habits[i]!.id, done: habits[i]!.done, outing: habits[i]!.outing, outside: habit.outside, remind: habit.remind === "off" ? null : at(habit.remind) }));
      const nudge = settled ? nudgeOf(asking, said, { now, again: widget.again * MIN, quiet }) : null;

      const all = habits.every((habit) => habit.done);
      const finished = all ? source.finished() : null;
      return {
        day,
        habits,
        nudge: nudge && { habit: nudge.habit, key: nudge.key, at: new Date(nudge.at).toISOString() },
        out: said.out && habits.some((habit) => habit.id === said.out!.habit) ? { habit: said.out.habit, since: new Date(said.out.since).toISOString() } : null,
        full: fullDays(widget.habits.map((habit) => source.done(habitId(habit))), day),
        page: source.page(),
        finished: finished === null ? null : new Date(finished).toISOString(),
      } satisfies HabitsData;
    },
    // Keeps the forecast fresh beside the checks, so a tick never waits for a
    // slow answer from the internet.
    listen(widget, { signal, memory, wake }) {
      signal.addEventListener("abort", source.subscribe(wake));
      let timer = setTimeout(wake, 2_000);
      signal.addEventListener("abort", () => clearTimeout(timer));
      if (!widget.habits.some((habit) => habit.outside)) return;
      const look = async () => {
        const place = source.place();
        let wait = FORECAST;
        if (place) {
          try {
            const spans = await read(place, AbortSignal.any([signal, AbortSignal.timeout(12_000)]));
            memory.set("forecast", { at: source.now(), spans } satisfies Forecast);
            if (!signal.aborted) wake();
          } catch {
            // The last forecast stands until it is stale; the sun needs none.
            wait = RETRY;
          }
        }
        if (signal.aborted) return;
        // Set apart from the first wake's timer, which has fired by now.
        clearTimeout(poll);
        poll = setTimeout(() => void look(), wait);
      };
      let poll: ReturnType<typeof setTimeout> | undefined;
      signal.addEventListener("abort", () => clearTimeout(poll));
      void look();
    },
    // Someone out on a walk is happening now: the tile waits for them to come
    // back and say so. At its own size, since nobody is there to read it.
    activity: {
      level: (_widget, data) => ((data as HabitsData).out ? "active" : "quiet"),
      grow: (widget) => (widget.show === "standby" ? widget.size : undefined),
    },
    // With everything done it only comes by now and then.
    turn: (_widget, data, now) => {
      const { habits, finished } = data as HabitsData;
      if (habits.some((habit) => !habit.done)) return true;
      return (finished !== null && now - Date.parse(finished) < BOW) || new Date(now).getHours() % 3 === 0;
    },
    news: (_widget, data) => {
      const { nudge } = data as HabitsData;
      return nudge ? [{ key: nudge.key }] : [];
    },
    idle: (_widget, data) => (data as HabitsData).habits.every((habit) => habit.done),
  };
}

// The days a tick may be for: today, and yesterday, for what was done but not
// ticked.
export const tickable = (day: string, today: string): boolean => day === today || day === addDays(today, -1);
