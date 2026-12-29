import { z } from "zod";
import { MAX_PROMPT } from "./proof.ts";

// The daily page: the first thing on the wall each morning, with a passage
// from a book of dated entries, the day ahead, the night behind, and a timer
// to write by. This file holds what both halves share: its settings, when one
// day ends and the next begins, and the words for the night's recap.

export const dailySchema = z.object({
  enabled: z.boolean().default(true),
  // An EPUB with an entry for each date, relative to dashboard.yaml. Unset,
  // the page shows the day without a passage.
  book: z.string().min(1).optional(),
  // When a new day begins, so a late night still counts as the day before.
  day_start: z.string().regex(/^(0\d|1[01]):[0-5]\d$/, "write a morning time as \"04:00\", before noon").default("04:00"),
  // What the first open of the day does: `page` opens the daily page,
  // `button` leaves the wall up with a button that opens it.
  open: z.enum(["page", "button"]).default("page"),
  // Minutes with nobody touching the page before the wall comes back and the
  // button waits. 0 keeps the page up.
  untouched: z.number().int().min(0).max(240).default(30),
  // How Marquee opens. `full` runs the wallpaper from night to now before the
  // day's first page; every other open, and `short`, fades the wall up.
  opening: z.enum(["full", "short", "off"]).default("full"),
  // Minutes the writing timer starts at.
  minutes: z.number().int().min(1).max(120).default(10),
  // One soft bell when the writing time is up.
  bell: z.boolean().default(true),
  // Where the writing goes: the name of a Day One journal, or its id. Set, the
  // timer opens a page to type on. Unset, the writing is by hand.
  journal: z.string().min(1).optional(),
  // A tag for each entry, and whether the passage's title heads it.
  tag: z.string().min(1).optional(),
  heading: z.boolean().default(true),
  // Whether Claude Code corrects the spelling and grammar as a page is saved,
  // and what it is told, when not PROOF_PROMPT (proof.ts). Off until asked
  // for, since it sends the page to Claude.
  proofread: z.boolean().default(false),
  proofread_prompt: z.string().trim().min(1).max(MAX_PROMPT).optional(),
  // What sits beside the passage.
  calendar: z.boolean().default(true),
  weather: z.boolean().default(true),
  overnight: z.boolean().default(true),
});

export type DailyConfig = z.infer<typeof dailySchema>;

// The settings the wall may change. `book` is not one: a browser that could
// set it could name any file, so a book only arrives by upload.
export const dailySettings = z
  .strictObject({
    enabled: dailySchema.shape.enabled.unwrap(),
    day_start: dailySchema.shape.day_start.unwrap(),
    open: dailySchema.shape.open.unwrap(),
    untouched: dailySchema.shape.untouched.unwrap(),
    opening: dailySchema.shape.opening.unwrap(),
    minutes: dailySchema.shape.minutes.unwrap(),
    bell: dailySchema.shape.bell.unwrap(),
    // Null takes them out again.
    journal: dailySchema.shape.journal.unwrap().nullable(),
    tag: dailySchema.shape.tag.unwrap().nullable(),
    heading: dailySchema.shape.heading.unwrap(),
    proofread: dailySchema.shape.proofread.unwrap(),
    proofread_prompt: dailySchema.shape.proofread_prompt.unwrap().nullable(),
    calendar: dailySchema.shape.calendar.unwrap(),
    weather: dailySchema.shape.weather.unwrap(),
    overnight: dailySchema.shape.overnight.unwrap(),
  })
  .partial();

export type DailySettings = z.infer<typeof dailySettings>;

// Text with its italics kept.
export type Run = { text: string; italic?: true };
export type Block = { kind: "text" | "quote" | "item"; runs: Run[] };

// One dated entry of the book.
export type Passage = {
  title: string;
  epigraph: Run[][];
  source: Run[];
  body: Block[];
};

export type Book = { title: string; author: string | null; count: number };

// What GET /api/daily answers for a day. `problem` says why there is no
// passage, in words for the page.
export type DailyInfo = {
  day: string;
  seen: boolean;
  book: Book | null;
  passage: Passage | null;
  problem: string | null;
};

// What happened overnight, from the widgets that keep track.
export type Recap =
  | { kind: "added"; title: string; app: "sonarr" | "radarr"; count: number }
  | { kind: "ring"; camera: string; at: string }
  // `from` is null when the service was already down as Marquee started, and
  // `to` while it is still down.
  | { kind: "down"; name: string; from: string | null; to: string | null };

const pad = (n: number) => String(n).padStart(2, "0");
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

// The day `now` belongs to, as YYYY-MM-DD on this machine's clock. Before
// `start` it is still the day before.
export function dayOf(now: number, start: string): string {
  const at = new Date(now);
  const early = at.getHours() * 60 + at.getMinutes() < minutesOf(start);
  // Built from the calendar date, so a day of 23 or 25 hours still counts one.
  const day = new Date(at.getFullYear(), at.getMonth(), at.getDate() - (early ? 1 : 0));
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}

// Whether `now` falls between midnight and the start of the new day.
export function smallHours(now: number, start: string): boolean {
  const at = new Date(now);
  return at.getHours() * 60 + at.getMinutes() < minutesOf(start);
}

// Local midnight at the start of a day, `after` days on, plus `hours`.
export function dateOf(day: string, after = 0, hours = 0): Date {
  const [, year, month, date] = DAY.exec(day)!;
  return new Date(Number(year), Number(month) - 1, Number(date) + after, hours);
}

export function isDay(text: string): boolean {
  if (!DAY.test(text)) return false;
  const date = dateOf(text);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` === text;
}

// The night before a day: 8 pm to 10 am, or to now when it is still going.
export function nightOf(day: string, now: number): { since: number; until: number } {
  return { since: dateOf(day, -1, 20).getTime(), until: Math.min(now, dateOf(day, 0, 10).getTime()) };
}

const NUMBERS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
const count = (n: number, one: string, many: string) => `${NUMBERS[n] ?? n} ${n === 1 ? one : many}`;
const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

// The night in a few plain sentences. `time` writes a clock time the way the
// wall does.
export function recapLines(recap: readonly Recap[], time: (at: string) => string): string[] {
  const lines: string[] = [];

  const added = recap.filter((r) => r.kind === "added");
  const episodes = added.filter((r) => r.app === "sonarr").reduce((sum, r) => sum + r.count, 0);
  const films = added.filter((r) => r.app === "radarr").length;
  if (episodes + films > 0) {
    const titles = [...new Set(added.map((r) => r.title))];
    const what = [episodes > 0 ? count(episodes, "episode", "episodes") : "", films > 0 ? count(films, "film", "films") : ""].filter(Boolean);
    const said = what.map((each, i) => (i === 0 ? each : each.toLowerCase())).join(" and ");
    lines.push(titles.length <= 2 ? `${said} joined the library: ${list(titles)}.` : `${said} joined the library.`);
  }

  const cameras = new Map<string, string[]>();
  for (const ring of recap) if (ring.kind === "ring") cameras.set(ring.camera, [...(cameras.get(ring.camera) ?? []), ring.at]);
  for (const [camera, times] of cameras) {
    times.sort();
    const bell = cameras.size > 1 ? camera : "The doorbell";
    const last = time(times.at(-1)!);
    lines.push(times.length === 1 ? `${bell} rang at ${last}.` : times.length === 2 ? `${bell} rang twice, last at ${last}.` : `${bell} rang ${(NUMBERS[times.length] ?? String(times.length)).toLowerCase()} times, last at ${last}.`);
  }

  const outages = recap.filter((r) => r.kind === "down");
  const still = outages.filter((r) => r.to === null);
  if (still.length > 3) lines.push(`${count(still.length, "service is", "services are")} down.`);
  else for (const each of still) lines.push(each.from ? `${each.name} has been down since ${time(each.from)}.` : `${each.name} is down.`);
  const back = [...new Set(outages.filter((r) => r.to !== null && !still.some((s) => s.name === r.name)).map((r) => r.name))];
  if (back.length > 0) lines.push(back.length <= 3 ? `${list(back)} went down and came back.` : `${count(back.length, "service", "services")} went down and came back.`);
  return lines;
}
