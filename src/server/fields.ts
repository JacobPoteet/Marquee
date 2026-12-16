import { z } from "zod";
import { isAlias, isMap, isScalar, isSeq, parseDocument, type Document, type YAMLMap } from "yaml";
import { providers } from "../widgets/providers.ts";
import { widgetSchema, type WidgetType } from "../widgets/schemas.ts";
import type { EditResult } from "../widgets/bookmarks/edit.ts";
import { showModes } from "../widgets/placement.ts";
import type { Field, WidgetFields } from "../shared/fields.ts";

// The widget menu's settings forms, built from each widget type's schema, and
// the edits the menu makes. A form never holds a secret: a field a provider
// lists in `secret` is left out, and a field set through ${NAME} shows locked.
// The edit checks both again, so a request made by hand cannot write one.

type Json = { type?: string; enum?: unknown[]; anyOf?: Json[]; default?: unknown; minimum?: number; maximum?: number; items?: Json; properties?: Record<string, Json>; required?: string[] };

// Fields the menu has its own controls for, or that no form should change.
const OWN = new Set(["type", "show"]);

const LABELS: Record<string, string> = {
  title: "Name",
  size: "Size",
  busy: "Size when busy",
  shrink: "Shrinks to make room",
  replaces: "Takes the place of",
  verify_tls: "Check the TLS certificate",
  url: "Address",
  new_tab: "Open in a new tab",
  max_age: "Oldest story",
  top_minutes: "Top story for",
};

// What a number means, where the schema's comment says so.
const UNITS: Record<string, string> = {
  every: "s",
  max_age: "h",
  top_minutes: "min",
  before: "min",
  after: "min",
  soon: "min",
  alert: "min",
};
const MINUTES: ReadonlySet<WidgetType> = new Set(["calendar", "news", "weather"]);

const schemas = new Map<WidgetType, Json>(widgetSchema.options.map((option) => [option.shape.type.value as WidgetType, z.toJSONSchema(option, { io: "input" }) as Json]));

// The first segment of each secret path: `calendars.*.url` keeps the whole
// `calendars` list out of the form.
function secretKeys(type: WidgetType): Set<string> {
  const provider = (providers as Partial<Record<WidgetType, { secret?: readonly string[] }>>)[type];
  return new Set((provider?.secret ?? []).map((path) => path.split(".")[0]!));
}

// Every field of a type a form can edit, in schema order, and the rest of its
// keys, which stay for dashboard.yaml.
export function fieldsOf(type: WidgetType): WidgetFields {
  const schema = schemas.get(type);
  if (!schema?.properties) return { fields: [], elsewhere: [] };
  const secret = secretKeys(type);
  const required = new Set(schema.required ?? []);
  const fields: Field[] = [];
  const elsewhere: string[] = [];
  for (const [key, property] of Object.entries(schema.properties)) {
    if (OWN.has(key)) continue;
    // A secret, or a list holding one, is written in dashboard.yaml alone.
    if (secret.has(key)) {
      elsewhere.push(key);
      continue;
    }
    const field = describe(key, property, !required.has(key) || property.default !== undefined, type);
    if (field) fields.push(field);
    else elsewhere.push(key);
  }
  return { fields, elsewhere };
}

function describe(key: string, property: Json, optional: boolean, type: WidgetType): Field | null {
  const base = { key, label: labelOf(key, type), optional, ...(property.default !== undefined ? { default: property.default as Field["default"] } : {}) };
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

function labelOf(key: string, type: WidgetType): string {
  const words = LABELS[key] ?? `${key.charAt(0).toUpperCase()}${key.slice(1).replaceAll("_", " ")}`;
  const unit = key === "every" && MINUTES.has(type) ? "min" : UNITS[key];
  return unit ? `${words} (${unit})` : words;
}

// The fields of every widget on the first page, with those set through
// ${NAME} in the file marked locked.
export function pageFields(text: string): WidgetFields[] {
  const doc = parseDocument(text);
  const widgets = doc.getIn(["pages", 0, "widgets"], true);
  if (!isSeq(widgets)) return [];
  return widgets.items.map((node) => {
    if (!isMap(node)) return { fields: [], elsewhere: [] };
    const type = node.get("type");
    if (typeof type !== "string" || !schemas.has(type as WidgetType)) return { fields: [], elsewhere: [] };
    const own = fieldsOf(type as WidgetType);
    return { ...own, fields: own.fields.map((field) => (fromEnv(node, field.key) ? { ...field, locked: true } : field)) };
  });
}

// Whether a key's value, or anything inside it, names an environment variable.
function fromEnv(widget: YAMLMap, key: string): boolean {
  return holdsPlaceholder(widget.get(key, true));
}

function holdsPlaceholder(node: unknown): boolean {
  if (isAlias(node)) return true;
  if (isScalar(node)) return typeof node.value === "string" && node.value.includes("${");
  if (isSeq(node)) return node.items.some(holdsPlaceholder);
  if (isMap(node)) return node.items.some((pair) => holdsPlaceholder(pair.value));
  return false;
}

const value = z.union([z.string().max(2000), z.number().finite(), z.boolean(), z.array(z.string().max(200)).max(100), z.null()]);

export const widgetEdit = z.object({
  page: z.literal(0),
  widget: z.number().int().min(0),
  op: z.discriminatedUnion("op", [
    z.object({ op: z.literal("show"), show: z.enum(showModes) }),
    z.object({ op: z.literal("set"), values: z.record(z.string().regex(/^[a-z_]{1,40}$/), value) }),
    z.object({ op: z.literal("move"), index: z.number().int().min(0) }),
  ]),
});

export type WidgetEdit = z.infer<typeof widgetEdit>;

// Applies one menu change to the text of dashboard.yaml through the yaml
// library's document model, so comments, key order and flow style survive.
// ConfigStore.edit validates the result before it writes.
export function applyWidgetEdit(text: string, edit: WidgetEdit): EditResult {
  const doc = parseDocument(text);
  if (doc.errors.length > 0) return { ok: false, error: "dashboard.yaml has a YAML error; fix it by hand first" };
  const widgets = doc.getIn(["pages", edit.page, "widgets"], true);
  if (!isSeq(widgets)) return { ok: false, error: "Edit this page's widgets in dashboard.yaml" };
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
      const { fields } = fieldsOf(type);
      for (const [key, next] of Object.entries(op.values)) {
        const field = fields.find((candidate) => candidate.key === key);
        if (!field) return { ok: false, error: `${key} is not a setting the menu can change` };
        if (fromEnv(widget, key)) return { ok: false, error: `${field.label} is set in .env; change it there` };
        if (next === null) {
          widget.delete(key);
          continue;
        }
        if (JSON.stringify(next).includes("${")) return { ok: false, error: "Put a ${NAME} value in dashboard.yaml by hand" };
        const problem = kindProblem(field, next);
        if (problem) return { ok: false, error: problem };
        widget.set(key, node(doc, next));
      }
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

function kindProblem(field: Field, next: string | number | boolean | string[]): string | null {
  const ok = field.kind === "number" ? typeof next === "number" : field.kind === "boolean" ? typeof next === "boolean" : field.kind === "list" ? Array.isArray(next) : typeof next === "string";
  return ok ? null : `${field.label} takes a ${field.kind === "list" ? "list" : field.kind === "choice" ? "choice" : field.kind}`;
}

// A list is written on one line, [a, b], as the rest of the file writes them.
function node(doc: Document, next: string | number | boolean | string[]) {
  const created = doc.createNode(next);
  if (isSeq(created)) created.flow = true;
  return created;
}
