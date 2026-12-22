// The demo wall's clock. The page moves it through a day as you scroll, so
// everything the wall draws from the time, from the clock to the weather's
// hours, has to move with it. Import this before anything else: it swaps the
// frame's own Date for one that can be set.

const RealDate = Date;
let offset = 0;

class WallDate extends RealDate {
  constructor(...args: unknown[]) {
    if (args.length === 0) super(RealDate.now() + offset);
    else super(...(args as [number]));
  }
  static override now(): number {
    return RealDate.now() + offset;
  }
}
globalThis.Date = WallDate as DateConstructor;

// Views look at the time again every 10 seconds or more. Those timers are kept
// here so a jump redraws them at once.
const SLOW_MS = 10_000;
const looks = new Map<number, () => void>();
const { setInterval: every, clearInterval: stop } = window;
window.setInterval = ((run: () => void, ms?: number, ...args: unknown[]) => {
  const id = every(run, ms, ...args);
  if ((ms ?? 0) >= SLOW_MS) looks.set(id, run);
  return id;
}) as typeof window.setInterval;
window.clearInterval = ((id?: number) => {
  if (id !== undefined) looks.delete(id);
  stop(id);
}) as typeof window.clearInterval;

// Real time, which never jumps, for the runtime and the director.
export const steady = () => RealDate.now();

// Sets the wall to a time today, written "20:30".
export function setTime(time: string): void {
  const [hours, minutes] = time.split(":").map(Number);
  offset = new RealDate().setHours(hours!, minutes!, 0, 0) - RealDate.now();
}

export function lookAgain(): void {
  for (const look of looks.values()) look();
}

// The wall's time as hours, 20.5 for half past eight in the evening.
export function hourNow(): number {
  const now = new Date();
  return now.getHours() + now.getMinutes() / 60;
}
