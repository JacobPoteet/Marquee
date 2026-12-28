import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { EditApi } from "../../client/useEdit.ts";
import { widgetId, type Widget, type WidgetStates } from "../../shared/schema.ts";
import { useUnlock } from "../EditSheet.tsx";
import type { HabitOp, HabitsData, HabitState } from "./schema.ts";

// What the tile, the history sheet and the daily page share: the habits as
// they stand, and the ways to change them.

// The first habits widget on the page with anything to show.
export function habitsOn(widgets: readonly Widget[], states: WidgetStates): HabitsData | null {
  for (const [i, widget] of widgets.entries()) {
    const data = widget.type === "habits" ? (states[widgetId(0, i)]?.data as HabitsData | undefined) : undefined;
    if (data) return data;
  }
  return null;
}

export type Ticks = {
  // Whether this wall can be changed at all, so rows are buttons.
  able: boolean;
  habits: HabitState[];
  all: boolean;
  tick: (habit: HabitState, done?: boolean) => void;
  // Yesterday's, for one that was done and never ticked.
  mend: (habit: HabitState) => void;
  later: (habit: HabitState) => void;
  out: (habit: HabitState, out: boolean) => void;
  problem: string | null;
  // The edit code prompt; render it somewhere.
  dialog: ReactNode;
};

export function useTicks(data: HabitsData, edit: EditApi): Ticks {
  // A press shows at once, and gives way to the server's word when it comes.
  const [pressed, setPressed] = useState<{ since: HabitsData; done: ReadonlyMap<string, boolean> } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const { gated, dialog } = useUnlock(edit);
  const { sendHabit } = edit;
  const early = pressed?.since === data ? pressed.done : null;
  const habits = data.habits.map((habit) => {
    const done = early?.get(habit.id) ?? habit.done;
    if (done === habit.done) return habit;
    const days = `${habit.days.slice(0, -1)}${done ? "1" : "0"}`;
    return { ...habit, done, days, streak: Math.max(0, habit.streak + (done ? 1 : -1)), atRisk: false };
  });

  const send = useCallback(
    async (op: HabitOp) => {
      const error = await sendHabit(op);
      setProblem(error);
      if (error) setPressed(null);
    },
    [sendHabit],
  );

  return {
    able: edit.enabled,
    habits,
    all: habits.every((habit) => habit.done),
    tick: (habit, done = !habit.done) =>
      gated(() => {
        setPressed({ since: data, done: new Map([...(early ?? []), [habit.id, done]]) });
        void send({ op: "tick", habit: habit.id, day: data.day, done });
      }),
    mend: (habit) => gated(() => void send({ op: "tick", habit: habit.id, day: yesterdayOf(data.day), done: true })),
    later: (habit) => gated(() => void send({ op: "later", habit: habit.id })),
    out: (habit, out) => gated(() => void send({ op: "out", habit: habit.id, out })),
    problem,
    dialog,
  };
}

function yesterdayOf(day: string): string {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, date - 1)).toISOString().slice(0, 10);
}

// True from the moment `on` turns true while the view is up, and not for a
// view that arrives with it on already.
export function useTurned(on: boolean): boolean {
  const before = useRef(on);
  const [turned, setTurned] = useState(false);
  useEffect(() => {
    if (on !== before.current) setTurned(on);
    before.current = on;
  }, [on]);
  return turned;
}
