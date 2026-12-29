import type { Clutter } from "./schema.ts";

// A widget's settings as the widget menu draws them: one entry per field a
// form can edit. The server builds them from each type's schema
// (src/server/fields.ts) and leaves out every secret.

// A group is a nested setting, such as the clock's weather location; rows are
// a list of them, such as homelab's services. Either holds only plain fields.
export type FieldKind = "text" | "number" | "boolean" | "choice" | "list" | "group" | "rows";

export type Field = {
  key: string;
  label: string;
  kind: FieldKind;
  // The values a choice allows, or suggestions for a text field.
  options?: string[];
  // How a choice's values read, where the bare value would not say.
  words?: Record<string, string>;
  // In a row: holds what the named field said when the row was first saved, so
  // a renamed habit keeps its history. The form fills it in and never shows it.
  follows?: string;
  // A number's bounds, or the fewest rows a list takes.
  min?: number;
  max?: number;
  integer?: boolean;
  // What the widget uses when the field is left out of dashboard.yaml.
  default?: string | number | boolean | string[];
  // Whether the field may be left out, so the form can clear it.
  optional: boolean;
  // Set in .env through ${NAME}: the form shows it but cannot change it.
  locked?: boolean;
  // A group's own fields, or each row's.
  fields?: Field[];
  // Rows: a row holding only this key is written as a bare string, as the
  // file may write a news feed as its URL alone.
  bare?: string;
  // Rows or a group that also hold a key, which the form leaves out: it has a
  // place of its own (src/shared/setup.ts).
  keyed?: boolean;
};

// What GET /api/widgets/fields answers for the first page: each widget's
// editable fields, in config order, and the settings only dashboard.yaml can
// change.
export type WidgetFields = { fields: Field[]; elsewhere: string[] };

export type ShowMode = "always" | "standby" | "off";

// What a plain field holds, what a group or a row holds, and what a form
// sends for a field: null puts it back to its default.
export type Plain = string | number | boolean | string[];
export type Fields = Record<string, Plain>;
export type FieldValue = Plain | Fields | Fields[] | null;

// One change the widget menu makes to a widget, or, with `turns`, to how long
// a standby widget stays up and how full they keep the wall. `add` puts a new
// widget last on the page.
export type WidgetOp = { op: "show"; show: ShowMode } | { op: "set"; values: Record<string, FieldValue> } | { op: "move"; index: number } | { op: "turns"; stay?: number; clutter?: Clutter } | { op: "add"; type: string; values: Record<string, FieldValue> };
