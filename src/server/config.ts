import { readFile } from "node:fs/promises";
import { parse, YAMLParseError } from "yaml";
import { z } from "zod";
import { configSchema, type DashboardConfig } from "../shared/schema.ts";
import { catalogOf } from "../widgets/catalog.ts";
import { placement, showModes, tileSizes } from "../widgets/placement.ts";
import type { KeyNeed, Provider, Providers } from "../widgets/provider.ts";
import { providers as registeredProviders } from "../widgets/providers.ts";
import { widgetSchema, widgetTypes, type WidgetType } from "../widgets/schemas.ts";
import type { Unready } from "../widgets/unready.ts";
import { jsonOf, nearest, prune, widgetJson } from "./known.ts";

// Reads dashboard.yaml a piece at a time. The file may come from a newer
// Marquee than this one, or wait for a key nobody has pasted yet, so one thing
// this version cannot use never costs the rest: a widget that cannot run keeps
// its place as an `unready` one, a setting with a bad value falls back to its
// default, and one nobody knows is left out. Each is noted. Only a file that
// is no dashboard at all, such as broken YAML, gives no config.

//   widget:  a widget this version does not have
//   setting: a setting this version does not have
//   value:   a value it cannot use
//   key:     a credential, or any ${NAME}, that is not set
export type Problem = {
  kind: "widget" | "setting" | "value" | "key";
  // From the top of the file: pages.0.widgets.2.size.
  path: string;
  message: string;
  // For people, and the same wherever the widget sits on the page.
  note: string;
};

// `config` is the whole file, for the server. `clientConfig` is what a screen
// may see: every ${NAME} value and every key a provider marks secret removed.
export type Reading =
  | { ok: true; config: DashboardConfig; clientConfig: DashboardConfig; problems: Problem[] }
  | { ok: false; errors: string[] };

export type ParseResult = { ok: true; config: DashboardConfig; clientConfig: DashboardConfig } | { ok: false; errors: string[] };

type Env = Record<string, string | undefined>;

export const ENV_REF = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;
const HAS_ENV_REF = /\$\{[A-Za-z_][A-Za-z0-9_]*\}/;

// Replaces ${NAME} in every string value with the matching environment variable.
// A reference to an unset variable is reported in `missing`, so a widget waits
// for its key instead of sending an empty one upstream.
export function substituteEnv(value: unknown, env: Env, missing: Set<string>): unknown {
  if (typeof value === "string") {
    return value.replace(ENV_REF, (_, name: string) => {
      const found = env[name];
      if (found === undefined) {
        missing.add(name);
        return "";
      }
      return found;
    });
  }
  if (Array.isArray(value)) return value.map((item) => substituteEnv(item, env, missing));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, substituteEnv(item, env, missing)]),
    );
  }
  return value;
}

export function readConfig(text: string, env: Env, providers: Providers = registeredProviders): Reading {
  let raw: unknown;
  try {
    raw = parse(text);
  } catch (error) {
    if (error instanceof YAMLParseError) return { ok: false, errors: [`YAML: ${yamlProblem(error.message)}`] };
    throw error;
  }
  if (!isRecord(raw)) return { ok: false, errors: ["(root): the file has no settings in it"] };
  if (!Array.isArray(raw.pages) || raw.pages.length === 0) return { ok: false, errors: ["pages: give a list with at least one page"] };

  const problems: Problem[] = [];
  const { pages, ...rest } = raw;
  const settings = readSettings(rest, env, problems);
  const read: DashboardConfig["pages"] = [];
  for (const [p, page] of pages.entries()) {
    const widgets = isRecord(page) ? (page.widgets ?? []) : null;
    if (!isRecord(page) || !Array.isArray(widgets)) return { ok: false, errors: [`pages.${p}: a page has a name and a list of widgets`] };
    if (typeof page.name !== "string") problems.push({ kind: "value", path: `pages.${p}.name`, message: "a page takes a name", note: `Page ${p + 1} has no name.` });
    for (const key of Object.keys(page)) if (key !== "name" && key !== "widgets") problems.push(unknownSetting(`pages.${p}`, [key], "A page", nearest(key, ["name", "widgets"])));
    const missing = new Set<string>();
    const name = typeof page.name === "string" ? (substituteEnv(page.name, env, missing) as string) : `Page ${p + 1}`;
    for (const each of missing) problems.push(unset(`pages.${p}.name`, each, "A page's name"));
    const idOf = ids(p);
    read.push({ name, widgets: widgets.map((widget, w) => ({ ...readWidget(widget, env, providers, `pages.${p}.widgets.${w}`, problems), id: idOf(widget) })) });
  }
  const config: DashboardConfig = { ...settings, pages: read };
  return { ok: true, config, clientConfig: redact(raw, config, providers), problems };
}

// Names a page's widgets in turn: the page and the type, such as `0.weather`,
// and then `0.weather-2`. A widget keeps its name, and with it its data and
// what its provider remembers, as others come, go and trade places with it.
function ids(page: number): (widget: unknown) => string {
  const used = new Set<string>();
  return (widget) => {
    const type = isRecord(widget) && typeof widget.type === "string" ? widget.type.replace(/[^\w-]+/g, "-").slice(0, 60) : "";
    const base = `${page}.${type || "widget"}`;
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    return id;
  };
}

// All or nothing: a config with every part of it in order, or what is wrong.
export function parseConfig(text: string, env: Env, providers: Providers = registeredProviders): ParseResult {
  const reading = readConfig(text, env, providers);
  if (!reading.ok) return reading;
  const wrong = reading.problems.filter((problem) => problem.kind === "value" || problem.kind === "widget");
  const keys = reading.problems.filter((problem) => problem.kind === "key");
  if (keys.length > 0) return { ok: false, errors: [...new Set(keys.map((problem) => problem.message))] };
  if (wrong.length > 0) return { ok: false, errors: wrong.map((problem) => `${problem.path}: ${problem.message}`) };
  return { ok: true, config: reading.config, clientConfig: reading.clientConfig };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const unset = (path: string, name: string, where: string): Problem => ({
  kind: "key",
  path,
  message: `\${${name}} is not set in the environment or .env`,
  note: `${where} uses ${name}, which has no value yet.`,
});

function unknownSetting(base: string, path: string[], where: string, near: string | null): Problem {
  const name = path.filter((step) => !/^\d+$/.test(step)).join(".");
  return {
    kind: "setting",
    path: [base, ...path].filter(Boolean).join("."),
    message: "this version has no such setting",
    note: `${where} has no setting called \u201c${short(name)}\u201d in this version of Marquee. ${near ? `Did you mean ${near}?` : "It may need a newer one."}`,
  };
}

const short = (text: string) => (text.length > 60 ? `${text.slice(0, 60)}\u2026` : text);

type Settled = { data: Record<string, unknown> | null; issues: z.core.$ZodIssue[]; dropped: z.core.$ZodIssue[] };

// Parses an object, leaving out each setting it cannot use that has a default
// or may be left out. Null when what is wrong is not one of those, or `waits`
// says it is a key still to come, which no default stands in for.
function settle(schema: z.ZodType, shape: Record<string, z.ZodType>, value: Record<string, unknown>, waits: (issue: z.core.$ZodIssue) => boolean = () => false): Settled {
  const left = { ...value };
  const dropped: z.core.$ZodIssue[] = [];
  for (;;) {
    const result = schema.safeParse(left);
    if (result.success) return { data: result.data as Record<string, unknown>, issues: [], dropped };
    const issues = result.error.issues;
    const loose = issues.filter((issue) => !waits(issue)).filter(({ path: [key] }) => typeof key === "string" && left[key] !== undefined && shape[key]?.safeParse(undefined).success);
    if (loose.length < issues.length) return { data: null, issues: issues.filter((issue) => !loose.includes(issue)), dropped };
    for (const issue of loose) {
      dropped.push(issue);
      delete left[issue.path[0] as string];
    }
  }
}

const badValue = (base: string, issue: z.core.$ZodIssue, where: string, standsIn: boolean, absent = false): Problem => {
  const at = issue.path.map(String).join(".");
  return {
    kind: "value",
    path: [base, at].filter(Boolean).join("."),
    message: issue.message,
    note: absent ? `${where} has no ${at === "url" ? "address" : at}.` : `${where}: ${at ? `${at} is set to something this version cannot use` : "something is missing"}${standsIn ? ", so it has its default" : ""}. ${issue.message.replace(/\.$/, "")}.`,
  };
};

/* Everything but the pages. */

const settingsSchema = configSchema.omit({ pages: true });
const sections = Object.fromEntries((["location", "background", "daily", "director"] as const).map((key) => [key, configSchema.shape[key].unwrap() as z.ZodObject]));
const settingsJson = jsonOf(settingsSchema);

function readSettings(raw: Record<string, unknown>, env: Env, problems: Problem[]): Omit<DashboardConfig, "pages"> {
  const pruned = prune(settingsJson, raw, ({ path, near }) => problems.push(unknownSetting("", path, "dashboard.yaml", near))) as Record<string, unknown>;
  const value: Record<string, unknown> = {};
  const take = (given: Record<string, unknown>, into: Record<string, unknown>, base: string) => {
    for (const [key, inner] of Object.entries(given)) {
      const missing = new Set<string>();
      const filled = substituteEnv(inner, env, missing);
      const path = [base, key].filter(Boolean).join(".");
      if (missing.size === 0) into[key] = filled;
      else for (const name of missing) problems.push(unset(path, name, path));
    }
  };
  take(Object.fromEntries(Object.entries(pruned).filter(([key, inner]) => !(key in sections && isRecord(inner)))), value, "");
  for (const [key, section] of Object.entries(sections)) {
    const given = pruned[key];
    // `daily:` with every key commented out is null.
    if (given === null) delete value[key];
    if (!isRecord(given)) continue;
    const filled: Record<string, unknown> = {};
    take(given, filled, key);
    const { data, issues, dropped } = settle(section, section.shape, filled);
    for (const issue of dropped) problems.push(badValue(key, issue, key, true));
    for (const issue of issues) problems.push(badValue(key, issue, key, false));
    if (data) value[key] = filled;
    for (const issue of dropped) delete filled[issue.path[0] as string];
  }
  const { data, dropped } = settle(settingsSchema, settingsSchema.shape, value);
  for (const issue of dropped) problems.push(badValue("", issue, "dashboard.yaml", true));
  // Every setting has a default or is optional, so something is always left.
  return (data ?? settingsSchema.parse({})) as Omit<DashboardConfig, "pages">;
}

/* One widget. */

const options = new Map(widgetSchema.options.map((option) => [option.shape.type.value as string, option]));

function readWidget(raw: unknown, env: Env, providers: Providers, base: string, problems: Problem[]): z.infer<typeof widgetSchema> | Unready {
  const type = isRecord(raw) && typeof raw.type === "string" ? raw.type : "";
  const option = options.get(type);
  if (!isRecord(raw) || !option) {
    const near = type && nearest(type, widgetTypes);
    problems.push({
      kind: "widget",
      path: `${base}.type`,
      message: `Invalid discriminator value. Expected ${widgetTypes.map((each) => `'${each}'`).join(" | ")}`,
      note: type ? `This version of Marquee has no widget called \u201c${short(type)}\u201d. ${near ? `Did you mean ${near}?` : "It may need a newer one."}` : "A widget has no type, so Marquee cannot tell what it is.",
    });
    return { type: "unready", of: short(type) || "widget", why: "unknown", text: "Not in this version of Marquee", size: "small", busy: "none", shrink: true, show: "off", rotate: false, given: {} };
  }

  const where = catalogOf(type)?.name ?? type;
  const provider = providers[type as WidgetType] as Provider | undefined;
  const keys = provider?.keys ?? [];
  const pruned = prune(widgetJson.get(type as WidgetType)!, raw, ({ path, near }) => problems.push(unknownSetting(base, path, where, near))) as Record<string, unknown>;
  const missing = new Set<string>();
  const value = substituteEnv(pruned, env, missing) as Record<string, unknown>;

  const wanted: string[] = [];
  walk(pruned, (path, text) => {
    for (const [, name] of text.matchAll(ENV_REF)) {
      if (!missing.has(name!)) continue;
      problems.push(unset([base, ...path].join("."), name!, where));
      wanted.push(keyAt(keys, path)?.label ?? name!);
    }
  });

  const waits = (issue: z.core.$ZodIssue): string | null => {
    // Left out of the file, or a name in .env with nothing after it.
    const now = at(value, issue.path);
    if (now !== undefined && now !== "") return null;
    const path = issue.path.map(String);
    const label = keyAt(keys, path)?.label;
    if (label) return label;
    const written = at(pruned, issue.path);
    return typeof written === "string" ? (written.match(HAS_ENV_REF)?.[0].slice(2, -1) ?? null) : null;
  };
  const { data, issues, dropped } = settle(option, option.shape, value, (issue) => waits(issue) !== null);
  let blocked: string | null = null;
  for (const issue of dropped) problems.push(badValue(base, issue, where, true));
  for (const issue of issues) {
    const label = waits(issue);
    if (label === null) {
      const absent = issue.path.length > 0 && at(value, issue.path) === undefined;
      problems.push(badValue(base, issue, where, false, absent));
      blocked ??= absent ? `Needs its ${issue.path.at(-1) === "url" ? "address" : issue.path.map(String).join(".")}` : `${issue.path.length ? `${issue.path.map(String).join(".")}: ` : ""}${issue.message}`;
    } else if (!wanted.includes(label)) {
      wanted.push(label);
      problems.push({ kind: "key", path: [base, ...issue.path].map(String).join("."), message: `${[base, ...issue.path].map(String).join(".")}: no ${label}`, note: `${where} needs your ${label}.` });
    }
  }
  if (data && wanted.length === 0) return data as z.infer<typeof widgetSchema>;

  // Cannot run yet. What the file does say still fills in the widget's form.
  const given: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(option.shape as Record<string, z.ZodType>)) {
    if (key === "type") continue;
    const parsed = field.safeParse(value[key]);
    const kept = parsed.success ? parsed.data : value[key];
    if (kept !== undefined) given[key] = structuredClone(kept);
  }
  stripPlaceholders(pruned, given);
  for (const path of provider?.secret ?? []) deletePath(given, path.split("."));
  const place = z.object(placement("small")).partial().safeParse(given);
  const { size, title, shrink, show, replaces } = place.success ? place.data : {};
  return {
    type: "unready",
    of: type,
    why: blocked === null ? "keys" : "value",
    text: blocked ?? `Needs your ${andList([...new Set(wanted)])}`,
    ...(title === undefined ? {} : { title }),
    size: tileSizes.find((each) => each === size) ?? "small",
    busy: "none",
    shrink: shrink ?? true,
    show: showModes.find((each) => each === show) ?? "always",
    rotate: false,
    ...(replaces === undefined ? {} : { replaces }),
    given,
  } satisfies Unready;
}

const andList = (words: string[]) => (words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

const at = (value: unknown, path: readonly PropertyKey[]): unknown => path.reduce<unknown>((inner, step) => (inner as Record<PropertyKey, unknown> | null | undefined)?.[step], value);

// The entry for a path such as `calendars.0.url`.
export const keyAt = (keys: readonly KeyNeed[], path: readonly string[]): KeyNeed | undefined =>
  keys.find((key) => {
    const steps = key.path.split(".");
    return steps.length === path.length && steps.every((step, i) => step === "*" || step === path[i]);
  });

// Every string in a value, and where it sits.
export function walk(value: unknown, visit: (path: string[], text: string) => void, path: string[] = []): void {
  if (typeof value === "string") visit(path, value);
  else if (value !== null && typeof value === "object") for (const [key, inner] of Object.entries(value)) walk(inner, visit, [...path, key]);
}

// Copies the config without the values a browser must not see. A string that
// named an environment variable in the file is a secret wherever it sits, so
// the walk compares the parsed config with the file as written.
export function redact(raw: unknown, config: DashboardConfig, providers: Providers): DashboardConfig {
  const copy = structuredClone(config);
  stripPlaceholders(raw, copy);
  for (const page of copy.pages) {
    for (const widget of page.widgets) {
      const secret = providers[widget.type]?.secret ?? [];
      for (const path of secret) deletePath(widget, path.split("."));
    }
  }
  return copy;
}

// Deletes `sonarr.key` style paths; `*` steps into every item of a list, as
// in `clients.*.password`. A missing step means nothing to delete.
function deletePath(target: unknown, path: string[]): void {
  const [head, ...rest] = path;
  if (head === undefined || target === null || typeof target !== "object") return;
  if (head === "*") {
    for (const item of Object.values(target)) deletePath(item, rest);
    return;
  }
  const record = target as Record<string, unknown>;
  if (rest.length === 0) delete record[head];
  else deletePath(record[head], rest);
}

function stripPlaceholders(raw: unknown, out: unknown): void {
  if (Array.isArray(raw) && Array.isArray(out)) {
    raw.forEach((item, i) => {
      if (typeof item === "string" && HAS_ENV_REF.test(item)) out[i] = blank(out[i]);
      else stripPlaceholders(item, out[i]);
    });
    return;
  }
  if (raw === null || typeof raw !== "object" || out === null || typeof out !== "object") return;
  const target = out as Record<string, unknown>;
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "string" && HAS_ENV_REF.test(value)) delete target[key];
    else stripPlaceholders(value, target[key]);
  }
}

// A list item that named an environment variable. Its place stays, so the
// list keeps its order, but no string from it does: a schema may have turned
// it into an object, as a news feed URL becomes { url, name, top }.
function blank(value: unknown): unknown {
  if (typeof value === "string") return "";
  if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
  return Object.fromEntries(Object.entries(value).filter(([, field]) => typeof field !== "string"));
}

// The library's message ends with the offending line quoted, and some quote
// the token they stopped at. Errors reach every screen, so keep only what went
// wrong and where: "Unexpected scalar at node end at line 3, column 5".
export function yamlProblem(message: string): string {
  return message.split("\n")[0]!.replace(/: ".*"(?= at line)/, "").replace(/:\s*$/, "");
}

export async function loadConfig(path: string, env: Env): Promise<Reading & { text?: string }> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    return { ok: false, errors: [`Cannot read ${path}: ${(error as Error).message}`] };
  }
  return { ...readConfig(text, env), text };
}
