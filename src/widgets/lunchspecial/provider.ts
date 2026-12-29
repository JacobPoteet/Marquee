import type { Provider } from "../provider.ts";
import type { WidgetOf } from "../schemas.ts";
import type { LunchData } from "./schema.ts";

type Lunch = WidgetOf<"lunchspecial">;

// What LunchSpecial's /api/admin/wall answers, of the parts read here.
export type Report = {
  now: {
    players: { new: number; returning: number };
    started: number;
    pace: { typical: number; days: number } | null;
    lastStartedAt: string | null;
  };
  days: { date: string; players: number; started: number }[];
  weeks: { from: string; active: number }[];
  change: { delta: number; clear: boolean };
  won: { n: number; of: number };
  bookedAhead: number;
};

export const lunchspecialProvider: Provider<Lunch> = {
  every: (widget) => widget.every * 1000,
  secret: ["password"],
  keys: [
    { path: "password", env: "LUNCHSPECIAL_PASSWORD", label: "LunchSpecial password", from: "The live site's /admin password." },
  ],
  activity: {
    level: (widget, data) => (widget.show !== "standby" && (data as LunchData).crowd ? "active" : "quiet"),
  },
  // On standby the week is worth a turn on any day, before the first game too,
  // and a crowd is news once a day.
  turn: () => true,
  news: (_widget, data) => ((data as LunchData).crowd ? [{ key: `crowd after ${(data as LunchData).days.at(-1)?.date}` }] : []),
  // Nobody has played yet today, so a standby widget may have the tile.
  idle: (_widget, data) => (data as LunchData).started === 0,
  async fetch(widget, signal, memory) {
    let response = await send(widget, signal, "api/admin/wall", cookie(memory));
    if (response.status === 401) {
      await response.body?.cancel();
      memory.set("session", await login(widget, signal));
      response = await send(widget, signal, "api/admin/wall", cookie(memory));
    }
    if (response.status === 404) throw new Error("No wall report here. It needs LunchSpecial v1.18.0 or later");
    if (!response.ok) throw new Error(`Answered ${response.status}`);
    return summarise((await response.json()) as Report);
  },
};

export function summarise({ now, days, weeks, change, won, bookedAhead }: Report): LunchData {
  const recent = days.slice(-7);
  const usual = recent.reduce((sum, day) => sum + day.started, 0) / Math.max(1, recent.length);
  return {
    today: now.players,
    started: now.started,
    // A pace under one game is no baseline, as the dashboard has it.
    ahead: now.pace && now.pace.typical >= 1 ? Math.round(now.started - now.pace.typical) : null,
    // Days are small and swing a lot, so beating the average is nothing. Two
    // standard deviations over it is, with a floor for a very quiet week.
    crowd: now.started >= Math.max(5, usual + 2 * Math.sqrt(usual)),
    last: now.lastStartedAt,
    days: days.slice(-14).map(({ date, players }) => ({ date, players })),
    weeks: weeks.map((week) => ({ from: week.from, players: week.active })),
    change: { delta: change.delta, clear: change.clear },
    won: { n: won.n, of: won.of },
    booked: bookedAhead,
  };
}

const cookie = (memory: Map<string, unknown>) => memory.get("session") as string | undefined;

// The session lasts a week, so Marquee signs in about that often.
async function login(widget: Lunch, signal: AbortSignal): Promise<string> {
  const response = await send(widget, signal, "api/admin/login", undefined, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: widget.password }),
  });
  await response.body?.cancel();
  if (response.status === 401) throw new Error("Password refused");
  if (!response.ok) throw new Error(`Answered ${response.status} to the login`);
  const session = response.headers.get("set-cookie")?.split(";")[0];
  if (!session) throw new Error("LunchSpecial gave no session");
  return session;
}

async function send(widget: Lunch, signal: AbortSignal, path: string, session?: string, init: RequestInit = {}): Promise<Response> {
  const url = new URL(path, widget.url.endsWith("/") ? widget.url : `${widget.url}/`);
  try {
    // A redirect is not followed, so the password only goes to `url`.
    return await fetch(url, {
      ...init,
      signal,
      redirect: "manual",
      headers: { accept: "application/json", ...(session ? { cookie: session } : {}), ...init.headers },
    });
  } catch (error) {
    if (signal.aborted) throw new Error("No answer in time");
    const code = (error as { cause?: { code?: string } }).cause?.code;
    throw new Error(code === "ECONNREFUSED" ? "Refused the connection" : code === "ENOTFOUND" ? "Name not found" : "Can't reach LunchSpecial");
  }
}
