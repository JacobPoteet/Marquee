import { useCallback, useEffect, useRef, useState } from "react";
import { dayOf, type DailyInfo } from "../../shared/daily.ts";
import type { DashboardConfig } from "../../shared/schema.ts";
import { pretend } from "../pretend.ts";
import { chime, wakeSound } from "./bell.ts";
import { countsUp, endTimer, isOut, isPaused, keepGoing, mayRing, newTimer, opensPage, pauseTimer, ringTimer, type Timer } from "./rules.ts";

// Runs the daily page: decides on load whether it opens by itself, watches
// for the new day while the wall stays up, and keeps the writing timer. The
// server remembers the last day read, so one screen's morning counts for all.

// deciding: the config or the day's entry is still on its way.
export type Stage = "deciding" | "page" | "writing" | "wall";

export type DailyApi = {
  // Whether the wall has a daily page at all.
  on: boolean;
  stage: Stage;
  // This load went to the page by itself, so it gets the full opening.
  first: boolean;
  // The day on the page, or the day the button offers.
  info: DailyInfo | null;
  // Today's page is waiting to be read.
  waiting: boolean;
  timer: Timer | null;
  open: () => void;
  leave: () => void;
  dismiss: () => void;
  write: (minutes: number) => void;
  // Between the passage and the timer, which keeps running.
  turn: (to: "page" | "writing") => void;
  pause: () => void;
  // On past the end, counting up.
  more: () => void;
  // The page was saved, so the writing is done however long is left.
  wrote: () => void;
  refresh: () => void;
};

// Sent by a tile that wants today's page opened.
export const OPEN_DAILY = "marquee-open-daily";

const TICK_MS = 15_000;
const MIN = 60_000;
// While someone used the page this recently, the app holds its updates.
const HOLD_MS = 30 * MIN;
// A bell for time that ran out while the PC slept would come from nowhere.
const LATE_MS = MIN;
const REFRESH_MS = 5 * MIN;
// A passage in sight this long has been read; a glance on the way past has not.
const READ_MS = MIN;

// `finished` hears when the writing timer runs out or the page is saved, and when someone leaves a
// passage they had time to read, for the habits those tick. Dismissing the
// page or letting it time out marks the day seen and is neither.
export function useDaily(config: DashboardConfig | null, known: boolean, finished: (by: "timer" | "passage", day: string) => void): DailyApi {
  const daily = config?.daily;
  const on = daily?.enabled === true;
  const start = daily?.day_start ?? "04:00";
  const [at, setStage] = useState<Stage>("deciding");
  // Switched off in the settings, the page goes at once.
  const stage = on || at === "deciding" ? at : "wall";
  const [first, setFirst] = useState(false);
  const [info, setInfo] = useState<DailyInfo | null>(null);
  const [timer, setTimer] = useState<Timer | null>(null);
  const [today, setToday] = useState(() => dayOf(pretend(Date.now()), start));
  const touched = useRef(0);
  // The last key on the writing screen.
  const typedAt = useRef(0);
  const booted = useRef(false);
  const up = stage === "page" || stage === "writing";
  const day = info?.day ?? null;

  // The first config settles where this load goes.
  useEffect(() => {
    if (!known || booted.current) return;
    booted.current = true;
    void (async () => {
      const opened = await openedNow();
      if (!daily || !on) return setStage("wall");
      const now = pretend(Date.now());
      const day = dayOf(now, daily.day_start);
      setToday(day);
      // A page that was up before a reload comes back as it was.
      const kept = readKept();
      const back = kept && (kept.timer || kept.day === day) ? kept : null;
      const next = await load(back?.day ?? day);
      setInfo(next);
      touched.current = Date.now();
      if (next && back) {
        setTimer(back.timer);
        return setStage(back.timer && back.writing ? "writing" : "page");
      }
      const page = next !== null && opensPage({ daily, seen: next.seen, opened, now });
      setFirst(page);
      setStage(page ? "page" : "wall");
    })();
  }, [known, daily, on]);

  const refresh = useCallback(() => {
    void load(day && up ? day : today).then((next) => next && setInfo(next));
  }, [day, up, today]);

  // A new book has another passage for today, and turned on, the page is offered.
  const book = daily?.book;
  const last = useRef({ on, book });
  useEffect(() => {
    if (stage === "deciding" || (last.current.on === on && last.current.book === book)) return;
    last.current = { on, book };
    if (on) refresh();
  }, [on, book, stage, refresh]);
  useEffect(() => {
    if (stage === "deciding") last.current = { on, book };
  }, [stage, on, book]);

  // The clock, looked at often enough that the new day arrives on time. A
  // timer in a sleeping PC fires as it wakes.
  useEffect(() => {
    if (!on) return;
    const look = () => setToday(dayOf(pretend(Date.now()), start));
    look();
    const id = setInterval(look, TICK_MS);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", look);
    };
  }, [on, start]);

  // On the wall: the day's entry as each day begins, asked again after a
  // failure, and now and then while it waits, since another screen may read it.
  useEffect(() => {
    if (!on || stage !== "wall") return;
    if (day === today && info?.seen) return;
    let live = true;
    const ask = () => void load(today).then((next) => live && next && setInfo(next));
    if (day !== today) ask();
    const id = setInterval(ask, day === today ? REFRESH_MS : TICK_MS);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [on, stage, today, day, info?.seen]);

  // On the page: note each touch, so a page nobody is reading gives the wall
  // back, and hold the app's updates while someone is.
  const untouched = daily?.untouched ?? 30;
  useEffect(() => {
    if (!up) return;
    touched.current = Date.now();
    const touch = (event: Event) => {
      touched.current = Date.now();
      // `input` too, since dictation and a paste press no key.
      if (event.target instanceof HTMLTextAreaElement && (event.type === "keydown" || event.type === "input")) typedAt.current = Date.now();
    };
    const events = ["pointermove", "pointerdown", "keydown", "input", "wheel"] as const;
    for (const event of events) window.addEventListener(event, touch, { passive: true });
    const look = () => {
      const idle = Date.now() - touched.current;
      // Counting up has no end, so there an untouched page is a forgotten one.
      const running = timer !== null && !timer.rung && !countsUp(timer) && !isPaused(timer);
      if (running || idle < HOLD_MS) void window.marquee?.daily.hold();
      if (running) return;
      if (untouched > 0 && idle >= untouched * MIN) {
        setTimer(null);
        setStage("wall");
      } else if (stage === "page" && idle >= HOLD_MS && day !== today) {
        // Left up overnight: turn to the new day's page.
        void load(today).then((next) => next && setInfo(next));
      }
    };
    look();
    const id = setInterval(look, TICK_MS);
    return () => {
      clearInterval(id);
      for (const event of events) window.removeEventListener(event, touch);
    };
  }, [up, stage, timer, untouched, today, day]);

  // A reload, for an update or a crash, comes back to the same place.
  useEffect(() => {
    if (stage === "deciding") return;
    if (up && day) keep({ day, writing: stage === "writing", timer });
    else keep(null);
  }, [stage, up, day, timer]);

  const read = useCallback((which: string) => {
    markSeen(which);
    setInfo((current) => (current?.day === which ? { ...current, seen: true } : current));
  }, []);

  // How long this day's passage has been in sight, and whether it has counted.
  const sight = useRef({ day: "", ms: 0, told: false });
  const passage = info?.passage ? day : null;
  useEffect(() => {
    if (stage !== "page" || !passage) return;
    if (sight.current.day !== passage) sight.current = { day: passage, ms: 0, told: false };
    let last = Date.now();
    const id = setInterval(() => {
      const now = Date.now();
      // A PC that slept was not being read.
      if (document.visibilityState === "visible" && now - last < 5000) sight.current.ms += now - last;
      last = now;
    }, 1000);
    return () => clearInterval(id);
  }, [stage, passage]);
  const doneReading = useCallback(() => {
    const { day: which, ms, told } = sight.current;
    if (told || !which || which !== day || ms < READ_MS) return;
    sight.current.told = true;
    finished("passage", which);
  }, [day, finished]);

  // The end of the writing time: the day counts as read, and one bell. For
  // someone typing, the screen waits for a pause to say so, and no bell rings.
  const bell = daily?.bell ?? true;
  useEffect(() => {
    if (!on || !timer || isPaused(timer) || countsUp(timer) || timer.rung) return;
    // Looked at rather than set for later: a long wait stops while the PC sleeps.
    const id = setInterval(() => {
      const now = Date.now();
      if (!isOut(timer, now)) return;
      if (!timer.counted) {
        // Writing by hand is not touching the page; the wait starts now.
        touched.current = now;
        if (day) {
          read(day);
          finished("timer", day);
        }
      }
      if (!mayRing(typedAt.current, now)) {
        if (!timer.counted) setTimer({ ...timer, counted: true });
        return;
      }
      if (bell && typedAt.current === 0 && now - timer.endsAt! < LATE_MS) chime();
      setTimer(ringTimer({ ...timer, counted: true }, typedAt.current));
      // Someone typing who went back to read the passage again is left to it.
      if (typedAt.current === 0) setStage("writing");
    }, 500);
    return () => clearInterval(id);
  }, [on, timer, bell, day, read, finished]);

  useScreenOn(stage === "writing" && timer !== null && !isPaused(timer) && !timer.rung);

  const leave = useCallback(() => {
    doneReading();
    if (day) read(day);
    setTimer(null);
    setStage("wall");
  }, [day, read, doneReading]);

  return {
    on,
    stage,
    first,
    info,
    waiting: on && stage === "wall" && day === today && info?.seen === false,
    timer,
    open: useCallback(() => {
      setFirst(false);
      setStage("page");
      if (day !== today) void load(today).then((next) => next && setInfo(next));
    }, [day, today]),
    leave,
    dismiss: useCallback(() => {
      if (day) read(day);
    }, [day, read]),
    write: useCallback((minutes) => {
      doneReading();
      wakeSound();
      typedAt.current = 0;
      setTimer(newTimer(minutes, Date.now()));
      setStage("writing");
    }, [doneReading]),
    turn: useCallback((to) => {
      wakeSound();
      // A saved page is the end of it. Time that only ran out is still there
      // to go on from, for someone back from reading the passage again.
      setTimer((current) => (current?.saved ? null : current));
      setStage(to);
    }, []),
    pause: useCallback(() => {
      wakeSound();
      setTimer((current) => current && pauseTimer(current, Date.now()));
    }, []),
    more: useCallback(() => {
      wakeSound();
      setTimer((current) => current && keepGoing(current, typedAt.current, Date.now()));
    }, []),
    wrote: useCallback(() => {
      touched.current = Date.now();
      setTimer((current) => current && endTimer(current, Date.now()));
      if (day) {
        read(day);
        finished("timer", day);
      }
    }, [day, read, finished]),
    refresh,
  };
}

const SEEN = "marquee-daily-seen";
const KEPT = "marquee-daily";
const OPEN = "marquee-open";

type Kept = { day: string; writing: boolean; timer: Timer | null };

// Storage can be off or full, and the page works without it.
function stored(storage: () => Storage, key: string): string | null {
  try {
    return storage().getItem(key);
  } catch {
    return null;
  }
}

function store(storage: () => Storage, key: string, value: string | null): void {
  try {
    if (value === null) storage().removeItem(key);
    else storage().setItem(key, value);
  } catch {
    // Nothing to do without it.
  }
}

const local = () => localStorage;
const session = () => sessionStorage;

function readKept(): Kept | null {
  try {
    return JSON.parse(stored(session, KEPT) ?? "null") as Kept | null;
  } catch {
    return null;
  }
}

const keep = (kept: Kept | null) => store(session, KEPT, kept && JSON.stringify(kept));

async function load(day: string): Promise<DailyInfo | null> {
  try {
    const response = await fetch(`/api/daily?day=${day}`, { signal: AbortSignal.timeout(6000) });
    if (!response.ok) return null;
    const info = (await response.json()) as DailyInfo;
    return (stored(local, SEEN) ?? "") >= day ? { ...info, seen: true } : info;
  } catch {
    return null;
  }
}

// This browser remembers too, since one without the edit code may not tell
// the server.
function markSeen(day: string): void {
  if ((stored(local, SEEN) ?? "") < day) store(local, SEEN, day);
  void fetch("/api/daily/seen", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ day }) }).catch(() => undefined);
}

// Whether someone just opened Marquee, rather than the page reloading itself.
// The Windows app knows; a browser goes by whether this tab has loaded before.
let answer: Promise<boolean> | null = null;
function openedNow(): Promise<boolean> {
  answer ??= (async () => {
    const reloaded = stored(session, OPEN) !== null;
    store(session, OPEN, "1");
    try {
      return window.marquee ? await window.marquee.daily.opened() : !reloaded;
    } catch {
      return !reloaded;
    }
  })();
  return answer;
}

// Keeps the screen on while the timer runs: nobody touches the PC while
// writing by hand. A browser without the API, or off HTTPS, goes without.
function useScreenOn(on: boolean): void {
  useEffect(() => {
    if (!on || !("wakeLock" in navigator)) return;
    let live = true;
    let lock: WakeLockSentinel | null = null;
    const ask = () => {
      if (document.visibilityState !== "visible") return;
      navigator.wakeLock.request("screen").then(
        (got) => {
          if (live) lock = got;
          else void got.release();
        },
        () => undefined,
      );
    };
    ask();
    // The browser lets go when the page is hidden.
    document.addEventListener("visibilitychange", ask);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", ask);
      void lock?.release();
    };
  }, [on]);
}
