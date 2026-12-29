import type { Field } from "./fields.ts";

// What GET /api/setup answers a browser that may edit: the keys Marquee takes
// and whether it has them, what it did not understand in your files, and what
// this version brought. Never a key's value.

export type Key = {
  // Where it goes: `github:token`, `calendar:calendars.0.url`, or a feature's
  // id. A second widget of a type is `github#2:token`.
  id: string;
  label: string;
  // What it is for: the widget's name, or what the feature does.
  used: string;
  from: string;
  link?: string;
  //   saved:    there is one
  //   missing:  its widget waits for it
  //   optional: there is none, and nothing waits
  state: "saved" | "missing" | "optional";
  // Its name in .env, once it has one.
  name: string | null;
  // Set outside Marquee, so the app cannot change it.
  outside: boolean;
  plain: boolean;
  // Its widget, by its place on the first page.
  widget: number | null;
  // Worth asking for: it is missing, its widget is on, and nobody has said
  // "Not now".
  ask: boolean;
};

export type Note = { id: string; text: string; read: boolean };

// A widget or a feature this version brought.
export type Offer = { id: string; title: string; about: string; widget?: string; key?: string };

export type SetupInfo = {
  // Whether this browser is on the PC that runs Marquee, which is the only
  // place a key may be pasted.
  here: boolean;
  // The very first start, before anyone has set anything up.
  welcome: boolean;
  keys: Key[];
  notes: Note[];
  offers: Offer[];
};

// Remembers an answer: `later` for keys, `seen` for offers and the welcome,
// and `read` for the notes there are now.
export type SetupOp = { op: "later"; id: string } | { op: "seen"; id: string } | { op: "read" } | { op: "place"; latitude: number; longitude: number };

export const WELCOME = "welcome";

// What POST /api/setup/key answers. A key that failed its test may still be
// saved, since what it opens may only be switched off.
export type KeyResult = { ok: true; tested: boolean } | { ok: false; error: string; tested: boolean };

// One widget type in the list to add from: the settings to fill in first, and
// what they start as.
export type Addable = { type: string; name: string; about: string; fields: Field[]; start: Record<string, unknown> };
