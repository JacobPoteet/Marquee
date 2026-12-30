import type { ArrData, Upcoming } from "../../src/widgets/arr/schema.ts";
import type { CalendarData, CalendarEvent } from "../../src/widgets/calendar/schema.ts";
import type { Accessory, HomebridgeData } from "../../src/widgets/homebridge/schema.ts";
import type { GithubData } from "../../src/widgets/github/schema.ts";
import type { HabitsData, HabitState } from "../../src/widgets/habits/schema.ts";
import { addDays, standing } from "../../src/widgets/habits/streak.ts";
import { memoriesOf, writing } from "../../src/widgets/journal/days.ts";
import type { JournalData } from "../../src/widgets/journal/schema.ts";
import type { HomelabData } from "../../src/widgets/homelab/schema.ts";
import type { LunchData } from "../../src/widgets/lunchspecial/schema.ts";
import type { NewsData, Story } from "../../src/widgets/news/schema.ts";
import type { PiholeData } from "../../src/widgets/pihole/schema.ts";
import type { ProxmoxData } from "../../src/widgets/proxmox/schema.ts";
import type { QbittorrentData } from "../../src/widgets/qbittorrent/schema.ts";
import type { Game, Side, SportsData } from "../../src/widgets/sports/schema.ts";
import type { Mover, Quote, StocksData } from "../../src/widgets/stocks/schema.ts";
import type { Stream, TautulliData } from "../../src/widgets/tautulli/schema.ts";
import type { Widget } from "../../src/widgets/schemas.ts";
import type { WeatherData } from "../../src/widgets/weather/location.ts";

// The sample data the demo's widgets answer with, in place of the real APIs.
// Each event is a switch the page flips; the data follows the switches and
// the clock. Names, prices and headlines are made up.

export const events = {
  outage: "The NAS stops answering",
  watch: "Someone starts watching Plex",
  watch2: "A second viewer joins",
  download: "A download starts",
  breaking: "Two feeds run the same story",
  imported: "Sonarr imports an episode",
  leak: "The leak sensor gets wet",
  hot: "Proxmox runs above 90%",
  game: "The Hawks are on",
  meeting: "A meeting is ten minutes away",
  pull: "A pull request opens",
  crowd: "Lunch Special draws a crowd",
  rally: "A stock jumps on the news",
  walk: "The sun is out and nobody has been for a walk",
  memory: "A day in the journal comes round again",
} as const;

export type EventName = keyof typeof events;
export type Switches = Record<EventName, number | null>;

const MIN = 60_000;
const HOUR = 60 * MIN;
const started = Date.now();

const iso = (ms: number) => new Date(ms).toISOString();
// A gentle wave, so numbers drift between checks the way live ones do.
const wave = (now: number, period: number, phase = 0) => Math.sin((now / period) * 2 * Math.PI + phase);

export function sample(widget: Widget, on: Switches, now: number, memory: Map<string, unknown>): unknown {
  switch (widget.type) {
    case "clock":
      return { ...weather(now), show: (memory.get("forecast") as "hourly" | "days" | undefined) ?? "hourly" };
    case "weather":
      return weather(now);
    case "homelab":
      return homelab(widget.services.map((s) => s.name), on, now);
    case "stocks":
      return stocks(widget.symbols, on, now);
    case "tautulli":
      return tautulli(on, now);
    case "news":
      return news(on, now);
    case "qbittorrent":
      return qbittorrent(on, now);
    case "arr":
      return arr(on, now);
    case "homebridge":
      return homebridge(on, now);
    case "pihole":
      return pihole(now);
    case "proxmox":
      return proxmox(on, now);
    case "sports":
      return sports(on, now);
    case "habits":
      return habits(widget.habits.map((habit) => habit.name), on, now);
    case "journal":
      return journal(on, now);
    case "calendar":
      return calendarFeed(on, now);
    case "github":
      return github(on, now);
    case "lunchspecial":
      return lunch(on, now);
    default:
      return {};
  }
}

function weather(now: number): WeatherData {
  const base = new Date(now);
  base.setMinutes(0, 0, 0);
  const hours = Array.from({ length: 24 }, (_, i) => {
    const at = base.getTime() + i * HOUR;
    const hour = new Date(at).getHours();
    const day = hour >= 7 && hour < 18;
    // Warmest mid-afternoon, coolest before dawn.
    const temp = Math.round(41 + 9 * Math.sin(((hour - 9) / 24) * 2 * Math.PI));
    const code = i >= 14 && i <= 18 ? 61 : i >= 10 ? 3 : 2;
    return { at: iso(at), temp, code, day, rain: code === 61 ? 70 : code === 3 ? 30 : 10 };
  });
  const days = Array.from({ length: 10 }, (_, i) => {
    const date = new Date(base.getTime() + (i + 1) * 24 * HOUR).toISOString().slice(0, 10);
    const codes = [61, 3, 2, 0, 71, 3, 2, 0, 1, 63];
    const high = [46, 44, 49, 52, 38, 40, 45, 50, 53, 47][i]!;
    return { date, high, low: high - 11, code: codes[i]!, rain: codes[i]! >= 51 ? 65 : 10 };
  });
  const current = hours[0]!;
  return {
    now: { temp: current.temp, feels: current.temp - 4, code: 2, day: current.day, wind: 8, humidity: 62 },
    today: { high: 50, low: 36, rain: 70 },
    hours,
    days,
    units: "F",
    wind: "mph",
  };
}

function homelab(names: string[], on: Switches, now: number): HomelabData {
  return {
    services: names.map((name, i) => {
      // The wall counts a service as down once it has failed for a minute.
      // The demo starts the NAS's failure a minute back, so the tile grows at once.
      if (name === "NAS" && on.outage !== null) return { up: false, reason: "Refused the connection", since: iso(on.outage - 60_000) };
      const since = started - (i + 2) * 26 * HOUR;
      return { up: true, ms: Math.round(14 + 9 * i + 6 * wave(now, 17_000, i)), since: iso(since) };
    }),
  };
}

const companies: Record<string, { name: string; close: number; drift: number }> = {
  ACME: { name: "Acme Corporation", close: 184.2, drift: 0.012 },
  GLBX: { name: "Globex Industries", close: 62.75, drift: -0.018 },
  INIT: { name: "Initech Systems", close: 311.4, drift: 0.004 },
  UMBR: { name: "Umbrella Biotech", close: 27.9, drift: -0.006 },
};

function stocks(symbols: Array<{ symbol: string; label?: string | undefined }>, on: Switches, now: number): StocksData {
  const quotes = symbols.map(({ symbol, label }, s): Quote => {
    const company = companies[symbol] ?? { name: symbol, close: 100, drift: 0.01 };
    // A day of five-minute prices: a trend, a slower swell and some chop.
    const spark = Array.from({ length: 64 }, (_, i) => {
      const t = i / 63;
      const value = company.close * (1 + company.drift * t + 0.006 * Math.sin(t * 9 + s) + 0.002 * Math.sin(t * 41 + s * 3));
      return Math.round(value * 100) / 100;
    });
    // A rally lifts the first symbol's last hour.
    if (on.rally !== null && s === 0) for (let i = 50; i < 64; i++) spark[i] = Math.round(spark[i]! * (1 + 0.011 * (i - 49)) * 100) / 100;
    const price = Math.round(spark[63]! * (1 + 0.0015 * wave(now, 23_000, s)) * 100) / 100;
    spark[63] = price;
    const change = Math.round((price - company.close) * 100) / 100;
    return {
      symbol,
      label: label ?? symbol,
      name: company.name,
      price,
      change,
      percent: Math.round((change / company.close) * 10_000) / 100,
      extended: null,
      spark,
      previousClose: company.close,
      session: "open",
    };
  });
  const mover = (symbol: string, name: string, price: number, percent: number): Mover => ({ symbol, name, price, percent });
  return {
    session: "open",
    quotes,
    story: on.rally === null ? null : { title: "Acme jumps after its rocket skates finally work", link: null, published: on.rally, until: Infinity },
    movers: {
      trending: [mover("HOOLI", "Hooli", 142.1, 3.4), mover("STRK", "Stark Dynamics", 88.6, -1.2), mover("WAYN", "Wayne Holdings", 205.3, 0.8), mover("CYBD", "Cyberdyne", 61.4, 5.9), mover("SOYL", "Soylent Foods", 12.7, -2.6)],
      gainers: [mover("CYBD", "Cyberdyne", 61.4, 5.9), mover("TYRL", "Tyrell", 34.2, 4.8), mover("HOOLI", "Hooli", 142.1, 3.4), mover("OSCP", "Oscorp", 77.9, 3.1), mover("VAND", "Vandelay Imports", 19.5, 2.7)],
      losers: [mover("MASS", "Massive Dynamic", 48.3, -6.2), mover("SOYL", "Soylent Foods", 12.7, -2.6), mover("ROXC", "Roxxon Energy", 92.4, -2.1), mover("STRK", "Stark Dynamics", 88.6, -1.2), mover("PIED", "Pied Piper", 9.8, -1.1)],
    },
  };
}

// Blender's open movies, so the demo names real films it may show.
const films: Array<Omit<Stream, "id" | "progress" | "paused">> = [
  { title: "Big Buck Bunny", detail: "2008", user: "alex", mode: "Direct play" },
  { title: "Sintel", detail: "2010", user: "sam", mode: "Transcode" },
];

function tautulli(on: Switches, now: number): TautulliData {
  const streams: Stream[] = [];
  ([on.watch, on.watch2] as const).forEach((since, i) => {
    if (since === null) return;
    // Starts a fifth of the way in and plays at a hundred times speed.
    const progress = Math.min(0.99, 0.2 + i * 0.35 + (now - since) / (10 * HOUR / 100));
    streams.push({ id: `s${i}`, ...films[i]!, progress, paused: false });
  });
  return { streams, library: { movies: 412, shows: 87 } };
}

function qbittorrent(on: Switches, now: number): QbittorrentData {
  const active =
    on.download === null
      ? []
      : [
          {
            name: "debian-13.2.0-amd64-DVD-1.iso",
            client: "qBittorrent",
            progress: Math.min(0.99, (now - on.download) / 90_000),
            speed: Math.round(38_000_000 + 6_000_000 * wave(now, 7_000)),
            eta: Math.max(1, Math.round((90_000 - (now - on.download)) / 1000)),
          },
        ];
  const down = active.reduce((sum, d) => sum + d.speed, 0);
  const up = 420_000;
  return { clients: [{ ok: true, name: "qBittorrent", down, up, leeching: active.length, seeding: 23 }], down, up, active };
}

const headlines: Array<[string, string, number]> = [
  ["City council approves the riverfront trail extension", "Valley Gazette", 22],
  ["Crosstown buses run late as crews finish winter repairs", "Valley Gazette", 48],
  ["Library adds Saturday hours at three branches", "Valley Gazette", 95],
  ["Rail line plans faster service between the two downtowns", "Wire Service", 130],
  ["Snow possible Thursday as a cold front moves through", "Wire Service", 185],
  ["High school robotics team heads to the state final", "Valley Gazette", 260],
  ["Farmers market moves indoors for the winter", "Valley Gazette", 340],
];

function news(on: Switches, now: number): NewsData {
  const stories: Story[] = headlines.map(([title, source, minutes]) => ({
    title,
    link: null,
    source,
    also: [],
    published: iso(now - minutes * MIN),
    summary: "",
  }));
  if (on.breaking !== null) {
    stories.unshift({
      title: "Water main break closes the Mill Street bridge in both directions",
      link: null,
      source: "Wire Service",
      also: ["Valley Gazette"],
      published: iso(on.breaking),
      summary: "Crews expect the bridge to stay shut through the evening rush while they repair the line.",
    });
  }
  return { stories, failed: [], topCandidates: [] };
}

const calendar = (now: number): Upcoming[] => [
  { title: "Spring", detail: "S1 E3", at: iso(now + 5 * HOUR), app: "sonarr" },
  { title: "Charge", detail: "Digital release", at: iso(now + 28 * HOUR), app: "radarr" },
  { title: "Sprite Fright", detail: "S2 E1", at: iso(now + 50 * HOUR), app: "sonarr" },
  { title: "Wing It!", detail: "In cinemas", at: iso(now + 4 * 24 * HOUR), app: "radarr" },
];

function arr(on: Switches, now: number): ArrData {
  return {
    sonarr: { ok: true, series: 87, missing: 3, queued: on.imported === null ? 1 : 0 },
    radarr: { ok: true, movies: 412, missing: 6, queued: 0 },
    prowlarr: { ok: true, grabs: 14, queries: 236, failures: 0 },
    upcoming: calendar(now),
    ...(on.imported !== null && { added: [{ title: "Spring", detail: "S1 E2", at: iso(on.imported), app: "sonarr" }] }),
  };
}

function homebridge(on: Switches, now: number): HomebridgeData {
  const long = iso(started - 3 * HOUR);
  const thing = (id: string, name: string, kind: Accessory["kind"], state: string, extra: Partial<Accessory> = {}): Accessory => ({
    id,
    name,
    kind,
    state,
    on: false,
    attention: false,
    since: long,
    changed: false,
    ...extra,
  });
  const wet = on.leak !== null;
  return {
    rooms: [
      {
        name: "Entry",
        accessories: [thing("lock", "Front door", "lock", "Locked"), thing("garage", "Garage", "garage", "Closed")],
      },
      {
        name: "Kitchen",
        accessories: [
          thing("leak", "Under the sink", "leak", wet ? "Leak" : "Dry", wet ? { on: true, attention: true, since: iso(on.leak!), changed: true } : {}),
          thing("lights", "Kitchen lights", "light", "On", { on: true, level: 70 }),
          thing("temp", "Kitchen", "temperature", `${Math.round(69 + wave(now, 60_000))}°`),
        ],
      },
    ],
  };
}

function pihole(now: number): PiholeData {
  const hourly = Array.from({ length: 24 }, (_, i) => Math.round(420 + 260 * Math.sin(((i - 6) / 24) * 2 * Math.PI) + 40 * Math.sin(i * 1.7)));
  // Counts up through the day, whichever way the page moves the clock.
  const total = 48_210 + Math.round((now % (24 * HOUR)) / 9_000);
  const blocked = Math.round(total * 0.183);
  return { total, blocked, percent: Math.round((blocked / total) * 1000) / 10, domains: 162_448, blocking: true, hourly };
}

function proxmox(on: Switches, now: number): ProxmoxData {
  const cpu = on.hot !== null ? 0.94 + 0.03 * wave(now, 5_000) : 0.18 + 0.06 * wave(now, 19_000);
  const memory = { used: 41.2 * 2 ** 30, total: 64 * 2 ** 30 };
  return {
    cpu,
    memory,
    storage: { name: "local-zfs", used: 1.31 * 2 ** 40, total: 3.6 * 2 ** 40 },
    nodes: [{ name: "pve", online: true, cpu, memory }],
    guests: { running: 11, stopped: 2 },
  };
}

// The tracked teams' games, on while the switch is. Each quarter takes 90
// seconds, ten times faster than a real one, and the score climbs as it goes.
function sports(on: Switches, now: number): SportsData {
  const side = (abbr: string, name: string, tracked: boolean, score: string | null, record: string, winner = false): Side => ({ abbr, name, score, logo: null, record, winner, tracked });
  const day = 24 * HOUR;
  const last: Game = {
    id: "last",
    league: "nfl",
    start: iso(started - 6 * day),
    state: "post",
    detail: "Final",
    away: side("RDG", "Ridgebacks", false, "13", "9-5"),
    home: side("HBR", "Hawks", true, "20", "10-4", true),
    broadcast: null,
    endedAt: started - 6 * day + 3 * HOUR,
  };
  const next: Game = {
    id: "next",
    league: "nfl",
    start: iso(started + 3 * day),
    state: "pre",
    detail: "",
    away: side("HBR", "Hawks", true, null, "10-4"),
    home: side("FRN", "Foundry", false, null, "7-7"),
    broadcast: "CBS",
  };
  if (on.game === null) return { games: [next, last] };
  // Joined late in the fourth quarter, with the Hawks behind and about to score.
  const kickoff = on.game - 291_000;
  const played = Math.min((now - kickoff) / 1000, 359);
  const quarter = Math.min(4, Math.floor(played / 90) + 1);
  const left = 90 - (played % 90);
  const clock = `${Math.floor((left / 90) * 15)}:${String(Math.floor(((left / 90) * 900) % 60)).padStart(2, "0")}`;
  const hawks = [0, 7, 7, 10, 17, 17, 24][Math.min(6, Math.floor(played / 50))]!;
  const lake = [0, 3, 10, 10, 13, 20, 20][Math.min(6, Math.floor(played / 55))]!;
  const today: Game = {
    id: "today",
    league: "nfl",
    start: iso(kickoff),
    state: "in",
    detail: `${clock} - ${["1st", "2nd", "3rd", "4th"][quarter - 1]}`,
    away: side("LKS", "Loons", false, String(lake), "8-6"),
    home: side("HBR", "Hawks", true, String(hawks), "10-4"),
    broadcast: "FOX",
  };
  // The other tracked team plays too: two games at once fill a large tile.
  const early: Game = {
    id: "early",
    league: "nba",
    start: iso(kickoff),
    state: "in",
    detail: "2:41 - 3rd",
    away: side("TID", "Tide", true, "71", "17-9"),
    home: side("SMT", "Summit", false, "68", "14-12"),
    broadcast: "ESPN",
  };
  return { games: [today, early] };
}

// A pull request whose checks run for twenty seconds and then pass.
function github(on: Switches, now: number): GithubData {
  const weekday = new Date(now).getDay();
  const days = Array.from({ length: 16 * 7 + weekday + 1 }, (_, i) => Math.max(0, Math.round(14 * Math.sin(i * 1.3) + 10 * Math.sin(i / 9))));
  const url = "https://github.com";
  return {
    url,
    streak: 12,
    best: 31,
    today: 4,
    year: 1_486,
    days: [...days.slice(0, -1), 4],
    until: new Date(now).toLocaleDateString("en-CA"),
    merged: { total: 14, repos: [{ name: "garden-bot", count: 8 }, { name: "dotfiles", count: 3 }, { name: "recipes", count: 2 }], others: 1 },
    pulls: on.pull === null ? [] : [{ repo: "garden-bot", title: "Water the tomatoes at dawn", url: `${url}/pulls`, state: now - on.pull < 20_000 ? "running" : "ready", updated: iso(on.pull) }],
    older: 0,
    broken: [],
    release: { repo: "garden-bot", tag: "v2.3.0", at: iso(started - 26 * HOUR) },
  };
}

// A quiet day at the diner, until the switch sends a crowd in.
function lunch(on: Switches, now: number): LunchData {
  const back = (days: number) => new Date(now - days * 24 * HOUR).toLocaleDateString("en-CA");
  const players = [9, 12, 8, 10, 14, 16, 11, 12, 13, 9, 14, 15, 19, 13];
  const crowd = on.crowd !== null;
  return {
    today: crowd ? { new: 24, returning: 11 } : { new: 3, returning: 5 },
    started: crowd ? 41 : 9,
    ahead: crowd ? 31 : -1,
    crowd,
    last: iso(now - 4 * MIN),
    days: players.map((count, i) => ({ date: back(players.length - i), players: count })),
    weeks: [38, 41, 47, 52, 61].map((count, i) => ({ from: back(7 * (5 - i)), players: count })),
    change: { delta: 9, clear: false },
    won: { n: 71, of: 82 },
    booked: 18,
  };
}

// Two habits done and one to go. The walk switch brings that one up.
function habits(names: readonly string[], on: Switches, now: number): HabitsData {
  const date = new Date(now);
  const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  const list = names.map((name, i): HabitState => {
    const gaps = [[9, 23, 24], [5, 17], [2, 6, 7, 13, 14, 20]][i % 3]!;
    const walk = i === names.length - 1;
    const done = new Set(Array.from({ length: 40 }, (_, back) => back).filter((back) => !gaps.includes(back) && !(walk && back === 0)).map((back) => addDays(day, -back)));
    const { streak, best, atRisk, missed, kept, of, days } = standing(done, day);
    const set = new Date(now).setHours(17, 24, 0, 0);
    return {
      id: name.toLowerCase(),
      name,
      ticks: "hand",
      done: done.has(day),
      missed,
      streak,
      best,
      atRisk,
      kept,
      of,
      days,
      outing: walk ? { kind: "go", at: iso(now), until: iso(set), ends: "dark", by: iso(set - 30 * MIN), set: iso(set), feels: 52, units: "F", code: 1, damp: false } : null,
    };
  });
  const last = list.at(-1)!;
  return { day, habits: list, nudge: on.walk === null ? null : { habit: last.id, key: `${day} ${last.id}`, at: iso(now) }, out: null, full: 4, page: false, finished: null };
}

// Four years of a journal nobody kept. The memory switch finds today in it.
function journal(on: Switches, now: number): JournalData {
  const date = new Date(now);
  const today = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  const words = new Map<string, number>();
  for (let back = 0; back < 4 * 365; back++) {
    // Steady of late, patchy before, and a holiday with nothing.
    const chance = (back * 7919 + 13) % 100;
    if (chance < (back < 24 ? 96 : back < 150 ? 72 : 48) && !(back > 70 && back < 82)) words.set(addDays(today, -back), 40 + ((back * 5381) % 620));
  }
  const years = new Set([1, 2, 4].map((past) => `${date.getFullYear() - past}${today.endsWith("-02-29") ? "-02-28" : today.slice(4)}`));
  return { today, ...writing(words, today), memories: on.memory === null ? null : memoriesOf(years, today), behind: null };
}

// A family calendar and a work one. The meeting switch puts a call ten
// minutes out, which grows a calendar tile, or brings one off standby.
function calendarFeed(on: Switches, now: number): CalendarData {
  const day = new Date(now);
  const at = (days: number, hours: number, minutes = 0) => new Date(day.getFullYear(), day.getMonth(), day.getDate() + days, hours, minutes).toISOString();
  const date = (days: number) => {
    const d = new Date(day.getFullYear(), day.getMonth(), day.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const event = (id: string, title: string, start: string, end: string, calendar: string, location: string | null = null, allDay = false): CalendarEvent => ({ id, title, start, end, allDay, calendar, location });
  const events = [
    event("recycling", "Recycling pickup", date(0), date(1), "Home", null, true),
    event("dinner", "Dinner with the Okafors", at(0, 19), at(0, 21), "Home", "Juniper Kitchen"),
    event("review", "Design review", at(1, 10), at(1, 11), "Work", "Room 4B"),
    event("dentist", "Dentist", at(1, 15, 30), at(1, 16, 30), "Home", "Elm St"),
    event("standup", "Standup", at(2, 9), at(2, 9, 15), "Work"),
  ];
  // The calendar stands by with nothing on, so the clock says so under its
  // date, until the meeting switch fills the next few days.
  if (on.meeting === null) return { events: [], failed: [] };
  events.unshift(event("call", "Call with the contractor", iso(on.meeting + 10 * MIN), iso(on.meeting + 40 * MIN), "Work"));
  return { events: events.filter((e) => e.allDay || Date.parse(e.end) > now), failed: [] };
}

