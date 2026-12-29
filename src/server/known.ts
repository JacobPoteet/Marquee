import { z } from "zod";
import { widgetSchema, type WidgetType } from "../widgets/schemas.ts";

// What this version of Marquee knows how to read, as JSON Schema: the widget
// menu builds its forms from it, and config.ts finds the settings it does not
// know, which a newer version may have added or a slip of the hand misspelt.

export type Json = { type?: string; enum?: unknown[]; anyOf?: Json[]; default?: unknown; minimum?: number; maximum?: number; minItems?: number; items?: Json; properties?: Record<string, Json>; required?: string[] };

export const jsonOf = (schema: z.ZodType): Json => z.toJSONSchema(schema, { io: "input" }) as Json;

export const widgetJson = new Map<WidgetType, Json>(widgetSchema.options.map((option) => [option.shape.type.value as WidgetType, jsonOf(option)]));

export type Unknown = { path: string[]; near: string | null };

// A copy of `value` without the keys its schema does not have, each reported.
export function prune(schema: Json, value: unknown, report: (unknown: Unknown) => void, path: string[] = []): unknown {
  if (value === null || typeof value !== "object") return value;
  const list = Array.isArray(value);
  const shape = schema.anyOf ? schema.anyOf.find((branch) => (list ? branch.type === "array" : branch.properties)) : schema;
  if (list) return shape?.items ? value.map((item, i) => prune(shape.items!, item, report, [...path, String(i)])) : value;
  const known = shape?.properties;
  if (!known) return value;
  const kept: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(value)) {
    if (Object.hasOwn(known, key)) kept[key] = prune(known[key]!, inner, report, [...path, key]);
    else report({ path: [...path, key], near: nearest(key, Object.keys(known).filter((name) => !Object.hasOwn(value, name))) });
  }
  return kept;
}

// The word someone most likely meant, or null when none is close.
export function nearest(word: string, among: readonly string[]): string | null {
  let best: string | null = null;
  // One slip in a short word, two in a longer one.
  let least = word.length < 6 ? 2 : 3;
  for (const each of among) {
    const far = distance(word.toLowerCase(), each.toLowerCase());
    if (far < least) [best, least] = [each, far];
  }
  return best;
}

// Letters added, dropped or changed between two words.
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]!;
}
