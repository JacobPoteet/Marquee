import { dayOf } from "../shared/daily.ts";
import type { DayEntries, Entry } from "../shared/journal.ts";
import type { History, JournalSource } from "../widgets/journal/provider.ts";
import type { WidgetOf } from "../widgets/schemas.ts";
import { DayOne, DayOneError, named, type Listed } from "./dayone.ts";
import type { ConfigStore } from "./store.ts";

// Reading Day One for the journal widget: which days have an entry, kept in
// memory without a word of them, and one day's entries whole for the reading
// window. Everything comes from the copy Day One's tool keeps on this PC, and
// nothing read here is written down or logged.

type Widget = WidgetOf<"journal">;
type Placed = { id: string; journal: string; day: string; words: number; streaks: boolean; memories: boolean };
type Index = { entries: Placed[]; several: boolean };

// Two widgets, or a restart of one, share a sync this recent.
const FRESH = 60_000;
const DAY = 24 * 60 * 60_000;

export class Entries implements JournalSource {
  #store: ConfigStore;
  #dayone: DayOne;
  #now: () => number;
  #indexes = new Map<string, Promise<Index>>();
  #listeners = new Set<() => void>();
  #pulling: Promise<boolean> | null = null;
  #pulled = -Infinity;
  #behind: string | null = null;

  constructor(store: ConfigStore, { dayone = new DayOne(), now = Date.now }: { dayone?: DayOne; now?: () => number } = {}) {
    this.#store = store;
    this.#dayone = dayone;
    this.#now = now;
  }

  today(): string {
    return dayOf(this.#now(), this.#dayStart());
  }

  behind(): string | null {
    return this.#behind;
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  // Day One's copy may hold something new, so it is read again.
  changed(): void {
    this.#indexes.clear();
    for (const listener of this.#listeners) listener();
  }

  pull(): Promise<boolean> {
    if (this.#behind === null && this.#now() - this.#pulled < FRESH) return Promise.resolve(true);
    this.#pulling ??= this.#pull().finally(() => {
      this.#pulling = null;
    });
    return this.#pulling;
  }

  async history(widget: Widget): Promise<History> {
    let index: Index;
    try {
      index = await this.#index(widget);
    } catch (error) {
      // This reaches every screen.
      throw new Error(openly(error), { cause: error });
    }
    const words = new Map<string, number>();
    for (const entry of index.entries) if (entry.streaks) words.set(entry.day, (words.get(entry.day) ?? 0) + entry.words);
    return { words, memories: new Set(index.entries.filter((entry) => entry.memories).map((entry) => entry.day)) };
  }

  // A day's entries, words and all. `memory` leaves out the journals Day One
  // keeps from On This Day. Null when no such widget is on the wall.
  async read(id: string, day: string, memory: boolean): Promise<DayEntries | null> {
    const widget = this.#store.config?.pages.flatMap((page) => page.widgets).find((each): each is Widget => each.type === "journal" && each.id === id);
    if (!widget) return null;
    const { entries, several } = await this.#index(widget);
    const wanted = entries.filter((entry) => entry.day === day && (entry.memories || !memory));
    const whole = await Promise.all(wanted.map(async (each) => ({ ...(await this.#dayone.entry(each.id)), journal: each.journal })));
    whole.sort((a, b) => a.at - b.at);
    return {
      day,
      entries: whole.map(({ at, zone, allDay, journal, tags, blocks, media }): Entry => ({ time: allDay ? null : clockIn(at, zone).time, journal: several ? journal : null, tags, blocks, media })),
    };
  }

  #dayStart(): string {
    return this.#store.config?.daily?.day_start ?? "04:00";
  }

  async #pull(): Promise<boolean> {
    try {
      await this.#dayone.sync();
      this.#behind = null;
    } catch (error) {
      this.#behind = openly(error);
    }
    this.#pulled = this.#now();
    this.changed();
    return this.#behind === null;
  }

  // Read once and kept until something changes, or it fails.
  #index(widget: Widget): Promise<Index> {
    const names = widget.journals ?? (this.#store.config?.daily?.journal ? [this.#store.config.daily.journal] : []);
    const start = this.#dayStart();
    const key = JSON.stringify([names, start]);
    const known = this.#indexes.get(key);
    if (known) return known;
    const index = this.#list(names, start);
    this.#indexes.set(key, index);
    index.catch(() => {
      if (this.#indexes.get(key) === index) this.#indexes.delete(key);
    });
    return index;
  }

  async #list(names: readonly string[], start: string): Promise<Index> {
    if (names.length === 0) throw new DayOneError("Name a Day One journal in this tile’s settings");
    const shelves = await this.#dayone.shelves();
    const chosen = [...new Set(names.map((name) => named(shelves, name)))].filter((shelf) => !shelf.concealed);
    if (chosen.length === 0) throw new DayOneError("Day One conceals this journal, so Marquee leaves it alone");
    const entries: Placed[] = [];
    for (const { id: journal, name, streaks, memories } of chosen) {
      for (const entry of await this.#dayone.entries(journal)) entries.push({ id: entry.id, journal: name, day: dayIn(entry, start), words: entry.words, streaks, memories });
    }
    return { entries, several: chosen.length > 1 };
  }
}

// What went wrong, without anything Day One's tool said itself: that is for
// someone who may read the journal.
const openly = (error: unknown) => (error instanceof DayOneError && !error.quoted ? error.message : "Day One’s command line tool could not read the journal");

// The day an entry belongs to where it was written, by the wall's own rule
// that a late night is still the day before. An all-day entry has no hour.
export function dayIn({ at, zone, allDay }: Pick<Listed, "at" | "zone" | "allDay">, start: string): string {
  const { day, time } = clockIn(at, zone);
  return allDay || time >= start ? day : clockIn(Date.parse(`${day}T12:00:00Z`) - DAY, "UTC").day;
}

const clocks = new Map<string, Intl.DateTimeFormat>();

// Day One means UTC by no zone, and one this PC does not know reads as its own.
function clockIn(at: number, zone: string | null): { day: string; time: string } {
  const name = zone ?? "UTC";
  let clock = clocks.get(name);
  if (!clock) {
    const options = { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" } as const;
    try {
      clock = new Intl.DateTimeFormat("en-US", { ...options, timeZone: name });
    } catch {
      clock = new Intl.DateTimeFormat("en-US", options);
    }
    clocks.set(name, clock);
  }
  const part = Object.fromEntries(clock.formatToParts(at).map(({ type, value }) => [type, value]));
  return { day: `${part.year!.padStart(4, "0")}-${part.month}-${part.day}`, time: `${part.hour}:${part.minute}` };
}
