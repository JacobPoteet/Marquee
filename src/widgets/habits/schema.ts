import { z } from "zod";
import { placement, showModes } from "../placement.ts";

// Things to do every day, ticked off on the wall. What was done is kept in
// habits.json beside dashboard.yaml (src/server/habits.ts); this holds the
// list itself, and when to say something about it.

const clock = "([01]\\d|2[0-3]):[0-5]\\d";

const habit = z.object({
  name: z.string().min(1),
  // What ticks it, besides a press: the daily page's writing timer running
  // out, or its passage having been read.
  ticks: z.enum(["hand", "timer", "passage"]).default("hand"),
  // Done outdoors: Marquee picks its time by the weather, the daylight and
  // the calendar, and gives a last call before dark. It finds the sun and the
  // forecast by the wall's `location`, or the first clock or weather tile's.
  outside: z.boolean().default(false),
  // How long it takes, for finding it a gap.
  minutes: z.number().int().min(5).max(240).default(30),
  // The earliest a reminder comes, or off for none.
  remind: z.string().regex(new RegExp(`^(off|${clock})$`), "write a time as \"11:00\", or off").default("10:00"),
  // The name it had before, so a renamed habit keeps its history.
  was: z.string().min(1).optional(),
});

// History is kept under the name, so two habits may not share one.
export const habitId = ({ name, was }: { name: string; was?: string }): string =>
  (was ?? name)
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "") || "habit";

export const habitsSchema = z.object({
  type: z.literal("habits"),
  ...placement("wide"),
  title: z.string().default("Every day"),
  habits: z
    .array(habit)
    .min(1)
    .max(8)
    .refine((habits) => new Set(habits.map(habitId)).size === habits.length, "Two habits share a name, or one has another's old name"),
  // On standby by default: the tile takes turns on the wall, and comes up
  // first to remind you. `show: always` keeps it up.
  show: z.enum(showModes).default("standby"),
  // Minutes before the same reminder comes again.
  again: z.number().int().min(15).max(720).default(120),
  // No reminders from this time until the next day.
  quiet: z.string().regex(new RegExp(`^${clock}$`), "write a time as \"20:00\"").default("20:00"),
});

export type Habit = z.infer<typeof habit>;

// What ends the good stretch for going out.
export type Ends = "dark" | "busy" | "rain" | "snow" | "ice" | "storm" | "cold" | "heat" | "quiet";

// When to go out today. Times are ISO.
//   go:   now is as good as it gets
//   wait: a better time is coming, `at`
//   last: the last good stretch is running out; leave by `by`
//   dark: not enough daylight left
//   stay: nothing left today is fit to go out in
export type Outing = {
  kind: "go" | "wait" | "last" | "dark" | "stay";
  at: string;
  until: string | null;
  ends: Ends | null;
  by: string | null;
  set: string | null;
  // How warm it feels at `at`, in `units`, and the sky then as a WMO code.
  // Null without a forecast.
  feels: number | null;
  units: "F" | "C";
  code: number | null;
  // The best there is today is wet.
  damp: boolean;
};

export type HabitState = {
  id: string;
  name: string;
  ticks: Habit["ticks"];
  done: boolean;
  // Undone yesterday, though it had been started by then.
  missed: boolean;
  streak: number;
  best: number;
  // Missed yesterday, so missing today would end the streak.
  atRisk: boolean;
  // How many of the last 28 days it was done, of those since the first time.
  kept: number;
  of: number;
  // The last 84 days, today last: 1 done, 0 not, - before the first time.
  days: string;
  outing: Outing | null;
};

export type HabitsData = {
  day: string;
  habits: HabitState[];
  // The one thing to bring up now, and since when.
  nudge: { habit: string; key: string; at: string } | null;
  // A habit someone went out to do.
  out: { habit: string; since: string } | null;
  // Of the last seven days, today included, how many had everything done.
  full: number;
  // Whether the wall has a daily page, where the timer and the passage are.
  page: boolean;
  // When the last one was ticked, while everything is done.
  finished: string | null;
};

export const habitOp = z.discriminatedUnion("op", [
  z.object({ op: z.literal("tick"), habit: z.string().min(1).max(200), day: z.string(), done: z.boolean() }),
  // The daily page saw the timer run out, or the passage read.
  z.object({ op: z.literal("auto"), by: z.enum(["timer", "passage"]), day: z.string() }),
  z.object({ op: z.literal("later"), habit: z.string().min(1).max(200) }),
  z.object({ op: z.literal("out"), habit: z.string().min(1).max(200), out: z.boolean() }),
]);

export type HabitOp = z.infer<typeof habitOp>;
