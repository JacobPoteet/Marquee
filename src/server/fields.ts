import { z } from "zod";
import { isAlias, isMap, isScalar, isSeq, parseDocument, YAMLSeq, type Document, type Node, type YAMLMap } from "yaml";
import { providers } from "../widgets/providers.ts";
import { widgetTypes, type WidgetType } from "../widgets/schemas.ts";
import { catalogOf } from "../widgets/catalog.ts";
import type { EditResult } from "../widgets/bookmarks/edit.ts";
import { showModes } from "../widgets/placement.ts";
import type { Field, FieldValue, Fields, Plain, WidgetFields } from "../shared/fields.ts";
import { CLUTTER } from "../shared/schema.ts";
import type { Addable } from "../shared/setup.ts";
import type { Provider } from "../widgets/provider.ts";
import { readConfig } from "./config.ts";
import { widgetJson as schemas, type Json } from "./known.ts";

// The widget menu's settings forms, built from each widget type's schema, and
// the edits the menu makes. A form never holds a secret: a field a provider
// lists in `secret` is left out, on its own or inside a group or a row, and has
// its own place to be pasted (setup.ts). A field set through ${NAME} shows
// locked. The edit checks both again, so a request made by hand cannot write one.

// Fields the menu has its own controls for, or that no form should change.
const OWN = new Set(["type", "show"]);

const LABELS: Record<string, string> = {
  title: "Name",
  size: "Size",
  busy: "Size when busy",
  shrink: "Shrinks to make room",
  replaces: "Takes the place of",
  rotate: "Takes turns on the wall",
  verify_tls: "Check the TLS certificate",
  url: "Address",
  new_tab: "Open in a new tab",
  max_age: "Oldest story",
  again: "Remind again after",
  quiet: "No reminders from",
  top_minutes: "Top story for",
};

// Labels for a group's or a row's fields, by the list they sit in.
const NESTED: Record<string, string> = {
  "services.check": "Check instead",
  "feeds.top": "May be the top story",
  "feeds.only": "Only stories matching",
  "feeds.skip": "Skip headlines with",
  "habits.ticks": "Ticked by",
  "habits.outside": "Outdoors, so mind the weather",
  "habits.minutes": "Takes",
  "habits.remind": "Remind from",
};

// How a choice's values read in the menu, where the bare value would not say.
const WORDS: Record<string, Record<string, string>> = {
  "habits.ticks": { hand: "Hand", timer: "Writing timer", passage: "Daily passage" },
};

// Fields that keep what another field of the row said first (Field.follows).
const FOLLOWS: Record<string, string> = { "habits.was": "name" };

// What a number means, where the schema's comment says so.
const UNITS: Record<string, string> = {
  every: "s",
  max_age: "h",
  top_minutes: "min",
  before: "min",
  after: "min",
  soon: "min",
  alert: "min",
  again: "min",
  minutes: "min",
};
const MINUTES: ReadonlySet<string> = new Set(["calendar", "news", "weather"]);

const keysOf = (type: WidgetType) => ((providers as Partial<Record<WidgetType, Provider>>)[type]?.keys ?? []);

// The secrets of a type, as paths with `*` for each row: `calendars.*.url`.
const secretPaths = (type: WidgetType): ReadonlySet<string> => new Set((providers as Partial<Record<WidgetType, Provider>>)[type]?.secret ?? []);

// Every field of a type a form can edit, in schema order, and the rest of its
// keys, which stay for dashboard.yaml.
export function fieldsOf(type: WidgetType): WidgetFields {
  const schema = schemas.get(type);
  if (!schema?.properties) return { fields: [], elsewhere: [] };
  const secret = secretPaths(type);
  const required = new Set(schema.required ?? []);
  const fields: Field[] = [];
  const elsewhere: string[] = [];
  for (const [key, property] of Object.entries(schema.properties)) {
    if (OWN.has(key) || secret.has(key)) continue;
    const field = describe(key, property, !required.has(key) || property.default !== undefined, type);
    if (field) fields.push(field);
    else elsewhere.push(key);
  }
  return { fields, elsewhere };
}

// `parent` is the group or list a field sits in: such fields hold plain
// values only, so a list of lists, such as bookmarks' groups of links, is
// left for its own editor or dashboard.yaml.
function describe(key: string, property: Json, optional: boolean, type: WidgetType, parent?: string): Field | null {
  const words = WORDS[`${parent}.${key}`];
  const follows = FOLLOWS[`${parent}.${key}`];
  const base = { key, label: labelOf(key, type, parent), optional, ...(words ? { words } : {}), ...(follows ? { follows } : {}), ...(property.default !== undefined ? { default: property.default as Field["default"] } : {}) };
  if (property.type === "object" || (property.type === "array" && (property.items?.type === "object" || property.items?.anyOf))) {
    if (parent) return null;
    return property.type === "object" ? group(base, property, type, key) : rows(base, property, type, key);
  }
  if (property.anyOf) {
    // A choice or anything else, such as a search engine's name or its URL.
    if (!property.anyOf.every((branch) => branch.type === "string")) return null;
    const options = property.anyOf.flatMap((branch) => (branch.enum ?? []) as string[]);
    return { ...base, kind: "text", ...(options.length ? { options } : {}) };
  }
  switch (property.type) {
    case "string":
      return property.enum ? { ...base, kind: "choice", options: property.enum as string[] } : { ...base, kind: "text" };
    case "number":
    case "integer":
      return {
        ...base,
        kind: "number",
        ...(property.type === "integer" ? { integer: true } : {}),
        ...(property.minimum !== undefined ? { min: property.minimum } : {}),
        ...(property.maximum !== undefined ? { max: property.maximum } : {}),
      };
    case "boolean":
      return { ...base, kind: "boolean" };
    case "array":
      return property.items?.type === "string" && !property.items.enum ? { ...base, kind: "list" } : null;
    default:
      return null;
  }
}

// A nested setting, such as the clock's weather: { latitude, longitude, units }.
function group(base: Omit<Field, "kind">, property: Json, type: WidgetType, key: string): Field | null {
  const found = inner(property, type, key, key);
  return found ? { ...base, kind: "group", ...found } : null;
}

// A list of nested settings, such as homelab's services. A list whose items
// may also be a bare string, as news feeds may be their URL alone, names the
// key that string stands for when the object has one required key.
function rows(base: Omit<Field, "kind">, property: Json, type: WidgetType, key: string): Field | null {
  const items = property.items!;
  const branches = items.anyOf ?? [items];
  const object = branches.find((branch) => branch.type === "object");
  if (!object || branches.some((branch) => branch !== object && branch.type !== "string")) return null;
  const found = inner(object, type, key, `${key}.*`);
  if (!found) return null;
  const required = object.required ?? [];
  const bare = branches.length > 1 && required.length === 1 ? required[0] : undefined;
  return { ...base, kind: "rows", ...found, ...(property.minItems !== undefined ? { min: property.minItems } : {}), ...(bare ? { bare } : {}) };
}

// `at` is where the fields sit, as a secret's path has it.
function inner(object: Json, type: WidgetType, parent: string, at: string): Pick<Field, "fields" | "keyed"> | null {
  const secret = secretPaths(type);
  const required = new Set(object.required ?? []);
  const fields: Field[] = [];
  let keyed = false;
  for (const [key, property] of Object.entries(object.properties ?? {})) {
    if (secret.has(`${at}.${key}`)) {
      keyed = true;
      continue;
    }
    const field = describe(key, property, !required.has(key) || property.default !== undefined, type, parent);
    if (!field) return null;
    fields.push(field);
  }
  return fields.length ? { fields, ...(keyed ? { keyed } : {}) } : null;
}

function labelOf(key: string, type: WidgetType, parent?: string): string {
  const words = (parent && NESTED[`${parent}.${key}`]) ?? LABELS[key] ?? `${key.charAt(0).toUpperCase()}${key.slice(1).replaceAll("_", " ")}`;
  const unit = key === "every" && MINUTES.has(parent ?? type) ? "min" : UNITS[key];
  return unit ? `${words} (${unit})` : words;
}

// The fields of every widget on the first page, with those set through
// ${NAME} in the file marked locked.
export function pageFields(text: string): WidgetFields[] {
  const doc = parseDocument(text);
  const widgets = doc.getIn(["pages", 0, "widgets"], true);
  if (!isSeq(widgets)) return [];
  const bad = badKeys(text);
  return widgets.items.map((node, i) => {
    if (!isMap(node)) return { fields: [], elsewhere: [] };
    const type = node.get("type");
    if (typeof type !== "string" || !schemas.has(type as WidgetType)) return { fields: [], elsewhere: [] };
    const own = fieldsOf(type as WidgetType);
    // A list the file has wrong is not what the form would show, and saving
    // the form would lose the rest of it.
    const broken = own.fields.filter((field) => field.fields && bad.has(`pages.0.widgets.${i}.${field.key}`));
    return {
      elsewhere: [...own.elsewhere, ...broken.map((field) => field.key)],
      fields: own.fields.filter((field) => !broken.includes(field)).map((field) => (fromEnv(node, field) ? { ...field, locked: true } : field)),
    };
  });
}

// The settings of each widget whose value this version cannot use.
function badKeys(text: string): ReadonlySet<string> {
  const reading = readConfig(text, {});
  return new Set(reading.ok ? reading.problems.filter((problem) => problem.kind === "value").map((problem) => problem.path.split(".").slice(0, 5).join(".")) : []);
}

// Whether a field's value, or anything the form shows inside it, names an
// environment variable.
function fromEnv(widget: YAMLMap, field: Field): boolean {
  const held = widget.get(field.key, true);
  if (!field.fields) return holdsPlaceholder(held);
  const shown = (node: unknown) => (isMap(node) ? field.fields!.some((inner) => holdsPlaceholder(node.get(inner.key, true))) : holdsPlaceholder(node));
  return isSeq(held) ? held.items.some(shown) : shown(held);
}

function holdsPlaceholder(node: unknown): boolean {
  if (isAlias(node)) return true;
  if (isScalar(node)) return typeof node.value === "string" && node.value.includes("${");
  if (isSeq(node)) return node.items.some(holdsPlaceholder);
  if (isMap(node)) return node.items.some((pair) => holdsPlaceholder(pair.value));
  return false;
}

const plain = z.union([z.string().max(2000), z.number().finite(), z.boolean(), z.array(z.string().max(200)).max(100)]);
const record = z.record(z.string().regex(/^[a-z_]{1,40}$/), plain);
const value = z.union([plain, record, z.array(record).max(100), z.null()]);

export const widgetEdit = z.object({
  page: z.literal(0),
  widget: z.number().int().min(0),
  op: z.discriminatedUnion("op", [
    z.object({ op: z.literal("show"), show: z.enum(showModes) }),
    z.object({ op: z.literal("set"), values: z.record(z.string().regex(/^[a-z_]{1,40}$/), value) }),
    z.object({ op: z.literal("move"), index: z.number().int().min(0) }),
    z.object({ op: z.literal("add"), type: z.enum(widgetTypes), values: z.record(z.string().regex(/^[a-z_]{1,40}$/), value) }),
    z.object({ op: z.literal("turns"), stay: z.number().int().min(1).max(240).optional(), clutter: z.enum(CLUTTER).optional() }),
  ]),
});

export type WidgetEdit = z.infer<typeof widgetEdit>;

// Applies one menu change to the text of dashboard.yaml through the yaml
// library's document model, so comments, key order and flow style survive.
// ConfigStore.edit validates the result before it writes.
// `held` says whether .env has a name already, for a new widget's keys.
export function applyWidgetEdit(text: string, edit: WidgetEdit, held: (name: string) => boolean = () => false): EditResult {
  const doc = parseDocument(text);
  if (doc.errors.length > 0) return { ok: false, error: "dashboard.yaml has a YAML error; fix it by hand first" };
  if (edit.op.op === "turns") {
    for (const key of ["stay", "clutter"] as const) if (edit.op[key] !== undefined) doc.setIn(["director", key], edit.op[key]);
    return { ok: true, text: doc.toString({ lineWidth: 0 }) };
  }
  const widgets = doc.getIn(["pages", edit.page, "widgets"], true);
  if (!isSeq(widgets)) return { ok: false, error: "Edit this page's widgets in dashboard.yaml" };
  if (edit.op.op === "add") return add(doc, widgets, edit.op, held);
  const widget = widgets.items[edit.widget];
  if (!isMap(widget)) return { ok: false, error: "That widget is not on the page" };
  const type = widget.get("type") as WidgetType;
  if (!schemas.has(type)) return { ok: false, error: "That widget has no type Marquee knows" };

  const op = edit.op;
  switch (op.op) {
    case "show": {
      // The type's own default leaves the key out, as a fresh config would.
      const fallback = schemas.get(type)?.properties?.show?.default ?? "always";
      if (op.show === fallback) widget.delete("show");
      else widget.set("show", op.show);
      break;
    }
    case "set": {
      const problem = setValues(doc, widget, type, op.values);
      if (problem) return { ok: false, error: problem };
      break;
    }
    case "move": {
      // The yaml library hangs the first widget's comment on the list
      // itself. Give it back to that widget, so the comment moves with it.
      const first = widgets.items[0];
      if (widgets.commentBefore && isMap(first) && !first.commentBefore) {
        first.commentBefore = widgets.commentBefore;
        widgets.commentBefore = undefined;
      }
      const [moved] = widgets.items.splice(edit.widget, 1);
      widgets.items.splice(Math.min(op.index, widgets.items.length), 0, moved);
      break;
    }
  }
  return { ok: true, text: doc.toString({ lineWidth: 0 }) };
}

// Sets a widget's fields from a form, or says what is wrong with one.
function setValues(doc: Document, widget: YAMLMap, type: WidgetType, values: Record<string, FieldValue>): string | null {
  const { fields } = fieldsOf(type);
  for (const [key, next] of Object.entries(values)) {
    const field = fields.find((candidate) => candidate.key === key);
    if (!field) return `${key} is not a setting the menu can change`;
    if (fromEnv(widget, field)) return `${field.label} is set in .env; change it there`;
    if (next === null) {
      widget.delete(key);
      continue;
    }
    if (JSON.stringify(next).includes("${")) return "Put a ${NAME} value in dashboard.yaml by hand";
    const problem = valueProblem(field, next);
    if (problem) return problem;
    if (field.kind === "group") setMap(doc, widget, field, next as Fields);
    else if (field.kind === "rows") setRows(doc, widget, field, next as Fields[]);
    else widget.set(key, node(doc, next as Plain));
  }
  return null;
}

// Puts a new widget last on the page. A key .env already has, from a widget
// that was here before, is used again; any other waits to be pasted.
function add(doc: Document, widgets: YAMLSeq, { type, values }: { type: WidgetType; values: Record<string, FieldValue> }, held: (name: string) => boolean): EditResult {
  const widget = doc.createNode({ type }) as YAMLMap;
  const { fields } = fieldsOf(type);
  for (const [key, first] of Object.entries(catalogOf(type)?.start ?? {})) {
    if (!(key in values) && !fields.some((field) => field.key === key)) widget.set(key, doc.createNode(first));
  }
  const problem = setValues(doc, widget, type, values);
  if (problem) return { ok: false, error: problem };
  for (const { path, env } of keysOf(type)) {
    if (path.includes(".") || !held(env)) continue;
    const name = doc.createNode(`\${${env}}`);
    name.type = "QUOTE_DOUBLE";
    widget.set(path, name);
  }
  // `widgets: []`, written on one line, would squeeze it in there.
  if (widgets.items.length === 0) widgets.flow = false;
  widgets.items.push(widget);
  return { ok: true, text: doc.toString({ lineWidth: 0 }) };
}

// The widget types there are to add, by name, each with the settings to fill
// in first.
export function addable(): Addable[] {
  const types = widgetTypes.flatMap((type) => {
    const entry = catalogOf(type);
    if (!entry) return [];
    const { name, about, ask = [], start = {} } = entry;
    return [{ type, name, about, fields: fieldsOf(type).fields.filter((field) => !field.optional || ask.includes(field.key)), start }];
  });
  return types.sort((a, b) => a.name.localeCompare(b.name));
}

const isRecord = (next: unknown): next is Fields => typeof next === "object" && next !== null && !Array.isArray(next);

function valueProblem(field: Field, next: Exclude<FieldValue, null>): string | null {
  if (field.kind === "group") return isRecord(next) ? recordProblem(field, next) : `${field.label} takes a group of settings`;
  if (field.kind === "rows") {
    if (!Array.isArray(next) || !next.every(isRecord)) return `${field.label} takes a list of rows`;
    for (const row of next as Fields[]) {
      const problem = recordProblem(field, row);
      if (problem) return problem;
    }
    return null;
  }
  if (isRecord(next) || (Array.isArray(next) && next.some(isRecord))) return kindProblem(field, "");
  return kindProblem(field, next as Plain);
}

// Each key of a group or a row is one of its fields, with a value of its kind.
function recordProblem(field: Field, record: Fields): string | null {
  for (const [key, next] of Object.entries(record)) {
    const inner = field.fields?.find((candidate) => candidate.key === key);
    if (!inner) return `${key} is not a setting of ${field.label}`;
    const problem = kindProblem(inner, next);
    if (problem) return `${field.label}: ${problem}`;
  }
  return null;
}

function kindProblem(field: Field, next: Plain): string | null {
  const ok = field.kind === "number" ? typeof next === "number" : field.kind === "boolean" ? typeof next === "boolean" : field.kind === "list" ? Array.isArray(next) : typeof next === "string";
  return ok ? null : `${field.label} takes a ${field.kind === "list" ? "list" : field.kind === "choice" ? "choice" : field.kind}`;
}

// A group's keys are set where they stand, so its comments and order stay;
// a key left out of `next` goes back to its default. A new group is written
// as a block, or on one line inside a list.
function setMap(doc: Document, parent: YAMLMap, field: Field, next: Fields): void {
  const current = parent.get(field.key, true);
  if (isMap(current)) updateMap(doc, current, field, next);
  else parent.set(field.key, mapNode(doc, next, false));
}

// Only the keys the form has are its to clear: a secret, or a setting from a
// newer Marquee, stays as the file has it.
function updateMap(doc: Document, map: YAMLMap, field: Field, next: Fields): void {
  for (const { key } of field.fields ?? []) if (!(key in next)) map.delete(key);
  for (const [key, value] of Object.entries(next)) {
    const current = map.get(key, true);
    if (isScalar(current) && current.value === value) continue;
    map.set(key, node(doc, value));
  }
}

function mapNode(doc: Document, next: Fields, flow: boolean): YAMLMap {
  const map = doc.createNode({}) as YAMLMap;
  map.flow = flow;
  for (const [key, value] of Object.entries(next)) map.set(key, node(doc, value));
  return map;
}

// A list of rows keeps every row that did not change as it was written, with
// its comments, wherever it moved to. A changed row is edited where it stands;
// a new one is written on one line, or as a bare string when it holds only
// the key a bare string stands for.
function setRows(doc: Document, widget: YAMLMap, field: Field, next: Fields[]): void {
  const current = widget.get(field.key, true);
  const old = isSeq(current) ? current.items : [];
  const used = new Set<number>();
  const kept: (unknown | undefined)[] = next.map((row) => {
    const wanted = canonical(row);
    const at = old.findIndex((item, i) => !used.has(i) && canonical(rowOf(item, field)) === wanted);
    if (at < 0) return undefined;
    used.add(at);
    return old[at];
  });
  // A changed row is the old one with the same first field, such as its
  // name, or else the one that stood in its place. Where rows hold a key and
  // some came or went, place says too little: a key must not end up with
  // another row's address, so such a row starts anew and asks for its own.
  const first = field.fields?.[0]?.key;
  const placed = !field.keyed || next.length === old.length;
  const items = next.map((row, i) => {
    if (kept[i]) return kept[i];
    const bareOnly = field.bare !== undefined && Object.keys(row).length === 1 && typeof row[field.bare] === "string";
    const free = (at: number) => at >= 0 && !used.has(at) && isMap(old[at]);
    let at = first === undefined || row[first] === undefined ? -1 : old.findIndex((item, j) => free(j) && isMap(item) && item.get(first) === row[first]);
    if (at < 0 && placed && free(i)) at = i;
    if (!bareOnly && at >= 0) {
      used.add(at);
      const same = old[at] as YAMLMap;
      updateMap(doc, same, field, row);
      return same;
    }
    return bareOnly ? doc.createNode(row[field.bare!]) : mapNode(doc, row, true);
  });
  if (isSeq(current)) {
    // The yaml library hangs the first row's comment on the list itself.
    const head = old[0] as Node | undefined;
    if (current.commentBefore && head && !head.commentBefore) {
      head.commentBefore = current.commentBefore;
      current.commentBefore = undefined;
    }
    current.items = items;
  }
  else {
    const list = new YAMLSeq();
    list.items = items;
    widget.set(field.key, list);
  }
}

// A row as the form would send it: a bare string becomes { [bare]: it }, and a
// key the form does not show, or one that says its default, is left out.
function rowOf(item: unknown, field: Field): unknown {
  if (field.bare && isScalar(item) && typeof item.value === "string") return { [field.bare]: item.value };
  if (!isMap(item)) return null;
  const held = item.toJSON() as Record<string, unknown>;
  return Object.fromEntries(field.fields!.flatMap((inner) => (held[inner.key] === undefined || JSON.stringify(held[inner.key]) === JSON.stringify(inner.default) ? [] : [[inner.key, held[inner.key]]])));
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([key, inner]) => `${JSON.stringify(key)}:${canonical(inner)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

// A list is written on one line, [a, b], as the rest of the file writes them.
function node(doc: Document, next: Plain) {
  const created = doc.createNode(next);
  if (isSeq(created)) created.flow = true;
  return created;
}
