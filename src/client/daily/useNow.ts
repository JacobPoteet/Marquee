import { useEffect, useState } from "react";
import { pretend } from "../pretend.ts";

// The time, looked at every so often. `real` leaves out `?at=`, for counting.
export function useNow(everyMs: number, real = false): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return real ? now : pretend(now);
}
