import type { Outing } from "./schema.ts";

// Which habit to bring up, and when. One at a time: a list of everything
// undone reads as a telling-off, and one thing is something you can go and do.

const MIN = 60_000;
// A reminder has the wall to itself this long before another may take over.
const TURN = 30 * MIN;
// What Later puts it off by.
export const LATER = 60 * MIN;

export type Nudge = { habit: string; key: string; at: number };

// What has been said today, kept through config changes.
export type Said = {
  day: string;
  nudge: Nudge | null;
  // When each habit was last brought up, and until when it was put off.
  asked: Map<string, number>;
  later: Map<string, number>;
  // Habits that have had today's last call.
  called: Set<string>;
  out: { habit: string; since: number } | null;
};

export const nothingSaid = (day: string): Said => ({ day, nudge: null, asked: new Map(), later: new Map(), called: new Set(), out: null });

export type Asking = { id: string; done: boolean; outing: Outing | null; outside: boolean; remind: number | null };

// The reminder to show now, noting in `said` what it brings up.
export function nudgeOf(habits: readonly Asking[], said: Said, { now, again, quiet }: { now: number; again: number; quiet: number }): Nudge | null {
  const fits = (habit: Asking) => !habit.outing || (habit.outing.kind !== "wait" && habit.outing.kind !== "stay");
  const open = (habit: Asking) => !habit.done && habit.remind !== null && now >= (said.later.get(habit.id) ?? 0) && fits(habit);
  const raise = (habit: Asking): Nudge => {
    said.asked.set(habit.id, now);
    said.nudge = { habit: habit.id, key: `${said.day} ${habit.id} ${now}`, at: now };
    return said.nudge;
  };
  if (said.out || now >= quiet) return (said.nudge = null);

  // The last call waits for nothing: not the hour it was set to start, nor
  // the time since the last reminder. It comes once.
  const call = habits.find((habit) => habit.outing?.kind === "last" && !said.called.has(habit.id) && !habit.done && habit.remind !== null);
  if (call) {
    said.called.add(call.id);
    said.later.delete(call.id);
    return raise(call);
  }

  const current = said.nudge && habits.find((habit) => habit.id === said.nudge!.habit);
  if (current && !open(current)) said.nudge = null;
  if (said.nudge && now - said.nudge.at < TURN) return said.nudge;

  const due = habits
    .filter((habit) => open(habit) && now >= habit.remind! && now - (said.asked.get(habit.id) ?? -Infinity) >= again)
    // Good weather does not wait; a journal does. Then whichever was brought
    // up longest ago.
    .sort((a, b) => Number(b.outside) - Number(a.outside) || (said.asked.get(a.id) ?? 0) - (said.asked.get(b.id) ?? 0))[0];
  return due ? raise(due) : said.nudge;
}
