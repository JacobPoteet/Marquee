import type { ShowMode, TileSize } from "./placement.ts";

// A widget dashboard.yaml asks for that cannot run yet: it is missing a key,
// a setting needs fixing, or this version of Marquee has no such widget. It
// keeps the widget's place on the page, since tiles, their data and edits all
// go by that place, so the rest of the wall carries on around it.
export type Unready = {
  type: "unready";
  // The type the file gives, which may be one no version has.
  of: string;
  //   keys:    a credential is not saved yet
  //   value:   a setting has no usable value, and no default to fall back on
  //   unknown: this version has no such widget, so it gets no tile
  why: "keys" | "value" | "unknown";
  // What the tile says, such as "Needs your GitHub token".
  text: string;
  title?: string;
  size: TileSize;
  busy: "none";
  shrink: boolean;
  show: ShowMode;
  rotate: false;
  replaces?: string[];
  // The settings the file does have, for the widget's form. Never a secret.
  given: Record<string, unknown>;
};
