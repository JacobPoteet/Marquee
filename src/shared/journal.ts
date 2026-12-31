import { z } from "zod";
import { isDay } from "./daily.ts";

// The morning's writing, on its way to Day One. The server keeps it and hands
// it over (src/server/journal.ts); the daily page's writing screen shows it.

// More than anyone writes in a morning, and small enough to save as they type.
export const MAX_TEXT = 200_000;

const day = z.string().refine(isDay);
// `response` makes the entry an answer to the day's passage: headed with its
// title, with the passage and its book quoted at the end, and tagged with the book. Asked for entry by entry.
export const draftOp = z.strictObject({ day, text: z.string().max(MAX_TEXT), response: z.boolean().default(false) });
export const dayOp = z.strictObject({ day });

// Where a finished page has got to.
//   held:    saved a moment ago, and can still be opened again
//   sending: on its way now
//   waiting: safe on this PC, and tried again until Day One can be reached
//   there:   in Day One
//   refused: Day One turned it down; the words are still here
// `unread` says why Claude could not check it, when it was asked to. Such a
// page is held for longer, so it can be checked again.
export type Sent = { state: "held" | "sending" | "waiting" | "there" | "refused"; words: number; problem: string | null; unread: string | null };

// What GET /api/journal answers for a day. `left` is earlier days whose words
// were never saved.
export type JournalInfo = {
  day: string;
  text: string;
  response: boolean;
  sent: Sent | null;
  left: { day: string; words: number }[];
};

export type DayOneJournal = { id: string; name: string };
export type DayOneJournals = { journals: DayOneJournal[]; problem: string | null };

export const wordsIn = (text: string): number => text.match(/\S+/gu)?.length ?? 0;
export const wordCount = (words: number): string => `${words.toLocaleString("en")} ${words === 1 ? "word" : "words"}`;

// Reading an entry back out of Day One (src/server/entries.ts). These answer
// only GET /api/journal/entries, never a widget's data, which every screen gets.

export type EntryRun = { text: string; bold?: true; italic?: true; strike?: true; code?: true };
// One line. `gap` when an empty one stood before it, and `mark` is what a list
// item hangs from.
export type EntryBlock = { kind: "text" | "heading" | "quote" | "item" | "code" | "rule"; runs: EntryRun[]; mark?: string; gap?: true };
export type EntryMedia = { photos: number; videos: number; audio: number; files: number };
export type Entry = {
  // On the clock where it was written, as HH:MM. Null for an all-day entry.
  time: string | null;
  // Named when the widget reads more than one journal.
  journal: string | null;
  tags: string[];
  blocks: EntryBlock[];
  media: EntryMedia;
};
export type DayEntries = { day: string; entries: Entry[] };
