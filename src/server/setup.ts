import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parse, parseDocument, Scalar } from "yaml";
import { z } from "zod";
import { WELCOME, type Key, type KeyResult, type Offer, type SetupInfo, type SetupOp } from "../shared/setup.ts";
import type { EditResult } from "../widgets/bookmarks/edit.ts";
import { catalog, catalogOf } from "../widgets/catalog.ts";
import type { KeyNeed, Provider, Providers } from "../widgets/provider.ts";
import { providers as registeredProviders } from "../widgets/providers.ts";
import type { WidgetType } from "../widgets/schemas.ts";
import { ENV_REF, keyAt, readConfig, walk } from "./config.ts";
import type { EnvFile } from "./env-file.ts";
import { within } from "./guard.ts";
import { replaceFile } from "./replace-file.ts";
import { features as registeredFeatures, SETTINGS, type Feature } from "./features.ts";
import type { ConfigStore } from "./store.ts";

// Setting Marquee up from the app: which keys it has and lacks, taking a new
// one, and what in your files it did not understand. A key comes in and never
// goes out again. It is tested, written to .env under a name Marquee picks, and
// dashboard.yaml gets the ${NAME}. A browser says where a key goes, by an id
// from `info`, and never names a variable itself.

const TEST_MS = 15_000;

export const setupOp = z.discriminatedUnion("op", [
  z.object({ op: z.literal("later"), id: z.string().max(200) }),
  z.object({ op: z.literal("seen"), id: z.string().max(200) }),
  z.object({ op: z.literal("read") }),
  z.object({ op: z.literal("place"), latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }),
]) satisfies z.ZodType<SetupOp>;

export const keyOp = z.object({
  id: z.string().min(1).max(200),
  value: z.string().trim().min(1, "Paste the key first").max(8192, "That is too long to be a key").regex(/^[^\p{Cc}]+$/u, "Paste it as one line"),
  // Save it without trying it out.
  untested: z.boolean().default(false),
});

// Where a key sits in dashboard.yaml. `env` is the name it is written under
// there now, null when it has none, or holds the key itself.
type Slot = { key: Key; at: { page: number; widget: number; path: string[]; type: string } | null; env: string | null; need?: KeyNeed; row?: string; feature?: Feature };

type Saved = { seen: string[]; later: string[]; read: string[] };

type Options = { own?: boolean; fresh?: boolean; providers?: Providers; features?: readonly Feature[]; onKey?: () => void };

export class Setup {
  #store: ConfigStore;
  #env: EnvFile | null;
  #own: boolean;
  #providers: Providers;
  #features: readonly Feature[];
  #onKey: () => void;
  #saved: Saved;
  #turn: Promise<unknown> = Promise.resolve();

  // `fresh` is a first start, with files Marquee has only just made. `onKey`
  // runs once a new key is in the environment.
  constructor(store: ConfigStore, env: EnvFile | null = null, { own = true, fresh = false, providers = registeredProviders, features = registeredFeatures, onKey = () => {} }: Options = {}) {
    this.#store = store;
    this.#env = env;
    this.#own = own;
    this.#providers = providers;
    this.#features = features;
    this.#onKey = onKey;
    // With no record yet, nothing here is news: it came with the first start,
    // or was there before Marquee kept one.
    const start: Saved = { seen: [...this.#offers().map((offer) => offer.id), ...(fresh ? [] : [WELCOME])], later: [], read: [] };
    this.#saved = own ? (this.#load() ?? start) : start;
    if (own && this.#saved === start) void this.#keep();
  }

  async info(here: boolean): Promise<SetupInfo> {
    const text = await this.#text();
    const slots = this.#slots(text);
    const { seen, read } = this.#saved;
    const notes = [...new Set([...this.#store.problems.filter((problem) => problem.kind !== "key").map((problem) => problem.note), ...this.#strangers(text)])];
    return {
      here: here && this.#own && this.#env !== null,
      welcome: this.#own && !seen.includes(WELCOME),
      keys: slots.map((slot) => slot.key),
      notes: notes.map((note) => ({ id: note, text: note, read: read.includes(note) })),
      offers: this.#offers().filter((offer) => !seen.includes(offer.id)),
    };
  }

  async apply(op: SetupOp): Promise<{ ok: true } | { ok: false; error: string }> {
    if (op.op === "place") return this.#store.edit((text) => applyPlace(text, op));
    if (op.op === "read") this.#saved.read = (await this.info(false)).notes.map((note) => note.id);
    else {
      const list = this.#saved[op.op];
      const known = op.op === "later" ? this.#slots(await this.#text()).some((slot) => slot.key.id === op.id) : op.id === WELCOME || this.#offers().some((offer) => offer.id === op.id);
      if (!known) return { ok: false, error: "Marquee does not know what that is" };
      if (!list.includes(op.id)) list.push(op.id);
    }
    await this.#keep();
    return { ok: true };
  }

  // Tries a key out, then saves it. One at a time, since each reads and writes
  // both files.
  save(ask: z.infer<typeof keyOp>): Promise<KeyResult> {
    const run = this.#turn.then(() => this.#save(ask));
    this.#turn = run.catch(() => undefined);
    return run;
  }

  async #save({ id, value, untested }: z.infer<typeof keyOp>): Promise<KeyResult> {
    const no = (error: string, tested = false): KeyResult => ({ ok: false, error, tested });
    if (!this.#own || !this.#env) return no("Marquee is showing the example dashboard. Copy config.example to config first");
    const text = await this.#text();
    const slot = this.#slots(text).find((each) => each.key.id === id);
    if (!slot) return no("That widget has moved or gone. Open this again");
    const env = this.#env;
    const name = slot.env ?? this.#nameFor(slot, text);
    if (SETTINGS.includes(name)) return no(`Set ${name} in .env by hand`);
    if (env.isOutside(name)) return no(`${name} is set outside Marquee, so change it there`);

    const write = (file: string) => (slot.at && slot.env === null ? applyKey(file, slot.at, name) : ({ ok: true, text: file }) satisfies EditResult);
    let tested = false;
    if (!untested) {
      const next = write(text);
      if (!next.ok) return no(next.error);
      const verdict = await this.#test(slot, next.text, { ...env.env, [name]: value }, value);
      if (verdict.error !== null) return no(verdict.error, true);
      tested = verdict.tested;
    }

    try {
      env.set(name, value);
    } catch (error) {
      return no(error instanceof Error ? error.message : "Marquee could not write .env");
    }
    this.#onKey();
    if (slot.at && slot.env === null) {
      const result = await this.#store.edit(write);
      if (!result.ok) return no(result.error);
    } else await this.#store.reload();
    this.#saved.later = this.#saved.later.filter((each) => each !== id);
    // A feature's key is its offer taken up.
    if (slot.feature && !this.#saved.seen.includes(offerOf(slot.feature))) this.#saved.seen.push(offerOf(slot.feature));
    await this.#keep();
    return { ok: true, tested };
  }

  // Runs the widget's own fetch, or the feature's check, with the new key.
  async #test(slot: Slot, text: string, env: Record<string, string | undefined>, value: string): Promise<{ tested: boolean; error: string | null }> {
    if (slot.feature) return { tested: slot.feature.check !== undefined, error: (await slot.feature.check?.(value, env)) ?? null };
    if (!slot.at) return { tested: false, error: null };
    const { page, widget: index, path, type } = slot.at;
    const provider = this.#providers[type as WidgetType] as Provider | undefined;
    const written = at(text, page, index);
    if (!provider || !written) return { tested: false, error: null };
    // The widget alone, without the parts that still wait for keys of their
    // own, such as Radarr while Sonarr's is tried.
    const alone = Object.fromEntries(Object.entries(written).filter(([key, inner]) => key === path[0] || !lacks(inner, env)));
    const reading = readConfig(JSON.stringify({ pages: [{ name: "Test", widgets: [alone] }] }), env, this.#providers);
    const widget = reading.ok ? reading.config.pages[0]?.widgets[0] : undefined;
    if (!widget) return { tested: false, error: null };
    if (widget.type === "unready") return widget.why === "keys" ? { tested: false, error: null } : { tested: true, error: widget.text };
    try {
      const signal = AbortSignal.timeout(TEST_MS);
      const data = await within(signal, provider.fetch(widget, signal, new Map()));
      return { tested: true, error: slot.need?.failed?.(data, path) ?? null };
    } catch (error) {
      return { tested: true, error: error instanceof Error && error.name !== "TimeoutError" ? error.message : "No answer in 15 seconds" };
    }
  }

  // Every key there is a place for, in the order of the file.
  #slots(text: string): Slot[] {
    const raw = plainly(text);
    const slots: Slot[] = [];
    const env = this.#env?.env ?? {};
    const push = (slot: Omit<Slot, "key">, key: Omit<Key, "ask" | "outside" | "name" | "plain">, on: boolean) =>
      slots.push({
        ...slot,
        key: { ...key, name: slot.env, outside: slot.env !== null && (this.#env?.isOutside(slot.env) ?? false), plain: slot.need?.plain ?? false, ask: key.state === "missing" && on && !this.#saved.later.includes(key.id) },
      });

    const count = new Map<string, number>();
    for (const [page, widgets] of widgetsOf(raw).entries()) {
      for (const [index, widget] of widgets.entries()) {
        const type = typeof widget?.type === "string" ? widget.type : "";
        const entry = catalogOf(type);
        if (!widget || !entry) continue;
        const n = (count.get(type) ?? 0) + 1;
        count.set(type, n);
        const provider = this.#providers[type as WidgetType] as Provider | undefined;
        const title = typeof widget.title === "string" && !widget.title.includes("${") ? widget.title : entry.name;
        const place = (path: string[]) => ({ id: `${type}${n > 1 ? `#${n}` : ""}:${path.join(".")}`, widget: page === 0 ? index : null });
        const on = widget.show !== "off";
        for (const need of provider?.keys ?? []) {
          for (const { path, row } of placesOf(widget, need.path.split("."))) {
            const held = dig(widget, path);
            const names = typeof held === "string" ? namesIn(held) : [];
            const has = names.length > 0 ? names.every((name) => env[name]) : held !== undefined && held !== null && held !== "";
            const state = has ? "saved" : need.optional && names.length === 0 ? "optional" : "missing";
            const which = row === undefined ? "" : ` (${row})`;
            push({ at: { page, widget: index, path, type }, env: names.find((name) => !env[name]) ?? names[0] ?? null, need, ...(row === undefined ? {} : { row }) }, { ...place(path), label: `${capital(need.label)}${which}`, used: title, from: need.from, ...(need.link ? { link: need.link } : {}), state }, on);
          }
        }
        // Anything else in the widget the file keeps in .env.
        walk(widget, (path, held) => {
          if (keyAt(provider?.keys ?? [], path)) return;
          const name = namesIn(held).find((each) => env[each] === undefined);
          if (name) push({ at: { page, widget: index, path, type }, env: name }, { ...place(path), label: name, used: title, from: `The value for ${path.join(".")} in this widget's settings.`, state: "missing" }, on);
        });
      }
    }
    for (const feature of this.#features) {
      push({ at: null, env: feature.env, feature }, { id: feature.id, label: feature.label, used: feature.used, from: feature.from, ...(feature.link ? { link: feature.link } : {}), state: env[feature.env]?.trim() ? "saved" : "optional", widget: null }, false);
    }
    return slots;
  }

  // The name a key goes under: the usual one, or the next free when another
  // part of the file has that.
  #nameFor({ need, row }: Slot, text: string): string {
    const base = `${need?.env ?? "KEY"}${need?.named ? `_${nameish(row ?? "")}` : ""}`;
    const used = new Set<string>();
    walk(plainly(text), (_, held) => namesIn(held).forEach((name) => used.add(name)));
    for (let n = 1; ; n++) {
      const name = n === 1 ? base : `${base}_${n}`;
      if (!used.has(name)) return name;
    }
  }

  // Names in .env that nothing in this version reads and the dashboard does
  // not mention, even in a comment.
  #strangers(text: string): string[] {
    const known = new Set([...SETTINGS, ...this.#features.map((feature) => feature.env), ...Object.values(this.#providers).flatMap((provider) => (provider?.keys ?? []).map((key) => key.env)), ...namesIn(text)]);
    return (this.#env?.names ?? []).filter((name) => !known.has(name)).map((name) => `.env has ${name}, which nothing in this version of Marquee uses. It may be for a newer one.`);
  }

  #offers(): Offer[] {
    return [
      ...Object.entries(catalog).map(([type, { name, about }]) => ({ id: `widget:${type}`, title: name, about, widget: type })),
      ...this.#features.map((feature) => ({ id: offerOf(feature), title: feature.label, about: `${feature.used}.`, key: feature.id })),
    ];
  }

  #text(): Promise<string> {
    return readFile(this.#store.path, "utf8").catch(() => "");
  }

  get #file(): string {
    return join(this.#store.dir, "setup.json");
  }

  #load(): Saved | null {
    if (!existsSync(this.#file)) return null;
    try {
      const list = z.array(z.string()).default([]);
      return z.object({ seen: list, later: list, read: list }).parse(JSON.parse(readFileSync(this.#file, "utf8")));
    } catch {
      return null;
    }
  }

  async #keep(): Promise<void> {
    if (this.#own) await replaceFile(this.#file, `${JSON.stringify(this.#saved, null, 2)}\n`).catch(() => undefined);
  }
}

const offerOf = (feature: Feature) => `key:${feature.id}`;
const capital = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
const namesIn = (text: string): string[] => [...text.matchAll(ENV_REF)].map((match) => match[1]!);
const nameish = (text: string) =>
  text
    .normalize("NFKD")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "") || "1";

type Raw = Record<string, unknown>;
const isRecord = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);

// The file as plain values, or nothing while its YAML is broken.
function plainly(text: string): unknown {
  try {
    return parse(text);
  } catch {
    return null;
  }
}

function widgetsOf(raw: unknown): (Raw | null)[][] {
  const pages = isRecord(raw) && Array.isArray(raw.pages) ? raw.pages : [];
  return pages.map((page) => (isRecord(page) && Array.isArray(page.widgets) ? page.widgets.map((widget) => (isRecord(widget) ? widget : null)) : []));
}

const at = (text: string, page: number, widget: number): Raw | null => widgetsOf(plainly(text))[page]?.[widget] ?? null;

const dig = (value: unknown, path: string[]): unknown => path.reduce<unknown>((inner, step) => (inner as Raw | null | undefined)?.[step], value);

const lacks = (value: unknown, env: Record<string, string | undefined>): boolean => {
  let missing = false;
  walk(value, (_, held) => (missing ||= namesIn(held).some((name) => !env[name])));
  return missing;
};

// The places a key path such as `calendars.*.url` leads to in a widget: one
// for each row there is, with the row's name, and none in a part left out.
function placesOf(widget: Raw, steps: string[]): { path: string[]; row?: string }[] {
  let places: { path: string[]; row?: string; held: unknown }[] = [{ path: [], held: widget }];
  for (const step of steps) {
    places = places.flatMap(({ path, row, held }) => {
      if (step !== "*") return isRecord(held) ? [{ path: [...path, step], ...(row === undefined ? {} : { row }), held: held[step] }] : [];
      return Array.isArray(held) ? held.map((item, i) => ({ path: [...path, String(i)], row: isRecord(item) && typeof item.name === "string" ? item.name : String(i + 1), held: item })) : [];
    });
  }
  return places.map(({ path, row }) => ({ path, ...(row === undefined ? {} : { row }) }));
}

// Points a widget's key at its name in .env.
export function applyKey(text: string, { page, widget, path, type }: { page: number; widget: number; path: string[]; type: string }, name: string): EditResult {
  const doc = parseDocument(text);
  const base = ["pages", page, "widgets", widget];
  if (doc.errors.length > 0) return { ok: false, error: "dashboard.yaml has a YAML error; fix it by hand first" };
  // Someone may have moved the widgets since the file was read.
  if (doc.getIn([...base, "type"]) !== type) return { ok: false, error: "That widget has moved or gone. Open this again" };
  const held = new Scalar(`\${${name}}`);
  held.type = Scalar.QUOTE_DOUBLE;
  doc.setIn([...base, ...path.map((step) => (/^\d+$/.test(step) ? Number(step) : step))], held);
  return { ok: true, text: doc.toString({ lineWidth: 0 }) };
}

function applyPlace(text: string, { latitude, longitude }: { latitude: number; longitude: number }): EditResult {
  const doc = parseDocument(text);
  if (doc.errors.length > 0) return { ok: false, error: "dashboard.yaml has a YAML error; fix it by hand first" };
  doc.setIn(["location"], doc.createNode({ latitude, longitude }));
  return { ok: true, text: doc.toString({ lineWidth: 0 }) };
}
