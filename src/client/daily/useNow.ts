import { pretend } from "../pretend.ts";
import { useNow as useClock } from "../useNow.ts";

// The time on the daily page. `real` leaves out `?at=`, for counting.
export function useNow(everyMs: number, real = false): number {
  const now = useClock(everyMs);
  return real ? now : pretend(now);
}
