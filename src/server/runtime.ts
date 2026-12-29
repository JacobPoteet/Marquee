import type { Clutter, DashboardConfig, WidgetStates } from "../shared/schema.ts";
import type { Recap } from "../shared/daily.ts";
import { fit, itemsOf, type Layout, type Place } from "../shared/layout.ts";
import { levels, type Asset, type Level, type Provider, type Providers, type WidgetState } from "../widgets/provider.ts";
import { busySize, isTicker, placement } from "../widgets/placement.ts";
import type { Widget } from "../widgets/schemas.ts";
import { guardAll, within } from "./guard.ts";
import { Director, type DirectorOptions, type Grant, type Room, type Want } from "./director.ts";

// Runs every widget that has a provider. Each widget on the wall gets its own
// timer, so one slow or dead API holds up nothing else. The runtime keeps the
// last result per widget, so a screen that connects gets data at once, and it
// tells listeners only when what a screen would show has changed.

type Listener = (id: string, state: WidgetState) => void;

type Instance = {
  // Everything its data depends on (keyOf). A change to it starts afresh.
  key: string;
  widget: Widget;
  provider: Provider;
  state: WidgetState;
  timer: NodeJS.Timeout | null;
  stop: AbortController;
  memory: Map<string, unknown>;
  // The level the data shows now, and since when, before rise and settle.
  raw: Level;
  rawSince: number;
  // The level the data asks for after rise and settle. The director decides
  // when the tile gets it; `state.level` is what it granted.
  wanted: Level;
  running: boolean;
  // A wake came while a check ran, so another follows at once.
  again: boolean;
  // Every news key seen so far and when, null before the first check, and the
  // latest keys that were new, numbered.
  seen: Map<string, number> | null;
  news: { n: number; keys: ReadonlySet<string> } | null;
};

// A fetch gets its interval to finish, but never more than 15 s.
const MAX_FETCH_MS = 15_000;
// The daily page waits this long for the night's recap.
const RECAP_MS = 8_000;
// How often levels are looked at again between fetches.
const LEVEL_TICK_MS = 5_000;

// A news key gone from the data this long is forgotten.
const FORGET_MS = 7 * 24 * 60 * 60_000;

export const DIRECTOR_DEFAULTS: DirectorOptions = { gap: 20_000, idle: 10 * 60_000, hold: 2 * 60_000, turns: 8 * 60_000, stay: 15 * 60_000, atOnce: 3 };
// The most standby widgets up together at each `clutter`.
const AT_ONCE: Record<Clutter, number> = { minimal: 1, light: 2, balanced: 3, full: Infinity };

// For a standby widget with nothing to fetch, such as bookmarks, so it takes
// its turn like the others.
const STILL: Provider = { every: () => 24 * 60 * 60_000, fetch: async () => undefined };

export class WidgetRuntime {
  #providers: Providers;
  #now: () => number;
  #instances = new Map<string, Instance>();
  #listeners = new Set<Listener>();
  #tick: NodeJS.Timeout | null = null;
  #director: Director;
  // For each standby widget, the ids of the tiles it may take, in order.
  #candidates = new Map<string, string[]>();
  #rotate = true;
  // Each page's widgets, its layout now and what that was fitted from, and
  // the fits tried since the config changed.
  #pages = new Map<string, readonly Widget[]>();
  #layouts = new Map<string, Layout>();
  #fitted = new Map<string, string>();
  #fits = new Map<string, Layout | null>();

  constructor(providers: Providers, now: () => number = Date.now) {
    this.#providers = guardAll(providers);
    this.#now = now;
    this.#director = new Director(DIRECTOR_DEFAULTS, now());
  }

  // Starts, keeps or stops widgets to match a new config. A widget keeps its
  // timer, its data and its memory while what it fetches stays the same,
  // wherever it moves and whatever size it takes.
  apply(config: DashboardConfig | null): void {
    const director = config?.director;
    this.#director.options = director
      ? {
          gap: director.gap * 1000,
          idle: director.spotlight ? director.idle * 60_000 : 0,
          hold: director.hold * 60_000,
          turns: director.spotlight ? director.turns * 60_000 : 0,
          stay: director.stay * 60_000,
          atOnce: AT_ONCE[director.clutter],
        }
      : DIRECTOR_DEFAULTS;
    this.#rotate = director?.spotlight ?? true;
    const pages = new Map(config?.pages.map((page, p) => [String(p), page.widgets]));
    // A page the change left alone keeps its layout, as it does on the screens.
    for (const page of this.#pages.keys()) {
      if (JSON.stringify(this.#pages.get(page)) === JSON.stringify(pages.get(page))) continue;
      this.#layouts.delete(page);
      this.#fitted.delete(page);
    }
    this.#pages = pages;
    this.#fits.clear();
    const wanted = new Map<string, Widget>();
    this.#candidates.clear();
    config?.pages.forEach((page) => {
      page.widgets.forEach((widget, w) => {
        if (widget.show === "off") return;
        const provider = this.#providers[widget.type] as Provider | undefined;
        if (provider && (provider.enabled?.(widget) ?? true)) wanted.set(widget.id, widget);
        else if (widget.show === "standby" && !isTicker(widget)) wanted.set(widget.id, widget);
        if (widget.show === "standby") this.#candidates.set(widget.id, candidates(page.widgets, w).map((i) => page.widgets[i]!.id));
      });
    });

    for (const [id, instance] of this.#instances) {
      const widget = wanted.get(id);
      if (!widget || keyOf(widget) !== instance.key) this.#stop(id);
    }
    for (const [id, widget] of wanted) {
      const instance = this.#instances.get(id);
      if (!instance) this.#start(id, widget);
      else if (JSON.stringify(widget) !== JSON.stringify(instance.widget)) {
        // Put on standby, it learns what is there before anything is news.
        if (widget.show !== instance.widget.show) Object.assign(instance, { seen: null, news: null });
        instance.widget = widget;
        // Some tiles ask for more at a larger size.
        this.#again(id, instance);
      }
    }
    this.#watchLevels();
  }

  get states(): WidgetStates {
    return Object.fromEntries([...this.#instances].map(([id, instance]) => [id, instance.state]));
  }

  // A file one widget's tile shows, fetched by its provider. Null when the
  // widget, its provider's asset hook or the name is unknown.
  async asset(id: string, name: string): Promise<Asset | null> {
    const instance = this.#instances.get(id);
    if (!instance?.provider.asset) return null;
    const signal = AbortSignal.timeout(MAX_FETCH_MS);
    return within(signal, instance.provider.asset(instance.widget, name, signal, instance.memory));
  }

  // What every widget says happened between two times. A widget that fails or
  // takes too long has nothing to say.
  async recap(since: number, until: number): Promise<Recap[]> {
    const signal = AbortSignal.timeout(RECAP_MS);
    const said = await Promise.all(
      [...this.#instances.values()].map(async ({ provider, widget, state, memory }) => {
        try {
          return (await within(signal, Promise.resolve(provider.recap?.(widget, { since, until, data: state.data, memory, signal })))) ?? [];
        } catch {
          return [];
        }
      }),
    );
    return said.flat();
  }

  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  close(): void {
    for (const id of [...this.#instances.keys()]) this.#stop(id);
  }

  // Works out the level the data asks for. A higher level counts once it has
  // held for `rise`, a lower one once it has held for `settle`.
  #want(instance: Instance, state: WidgetState): Level {
    const activity = instance.provider.activity;
    if (!activity) return "quiet";
    const now = this.#now();
    const raw = state.status === "ok" ? activity.level(instance.widget, state.data, now) : "quiet";
    if (raw !== instance.raw) {
      instance.raw = raw;
      instance.rawSince = now;
    }
    const shown = instance.wanted;
    const held = now - instance.rawSince;
    const rank = (level: Level) => levels.indexOf(level);
    let level = shown;
    if (rank(raw) > rank(shown) && held >= (activity.rise ?? 0)) level = raw;
    if (rank(raw) < rank(shown) && held >= (activity.settle ?? 0)) level = raw;
    instance.wanted = level;
    return level;
  }

  // Whether the widget has something worth showing off: its provider says
  // so, and the tile can grow or changes in place to show it. A standby
  // widget takes turns instead.
  #canShow(instance: Instance): boolean {
    const spotlight = instance.provider.spotlight;
    if (!spotlight || instance.state.status !== "ok") return false;
    if (instance.widget.show === "standby") return false;
    if (!spotlight.inPlace && busySize(instance.widget) === null) return false;
    return spotlight.has(instance.widget, instance.state.data, instance.memory, this.#now());
  }

  // Whether a standby widget has something worth a turn. One that is up keeps
  // its place through a failed check, and one that is off waits for a good one.
  #hasTurn({ widget, provider, state }: Instance): boolean {
    if (widget.show !== "standby" || isTicker(widget) || !widget.rotate || !this.#rotate) return false;
    if (state.status !== "ok" && !(state.status === "stale" && state.turn)) return false;
    const now = this.#now();
    return provider.turn ? provider.turn(widget, state.data, now) : !(provider.idle?.(widget, state.data, now) ?? false);
  }

  // Notes the keys a good check brought, and which of them are new.
  #learn(instance: Instance, data: unknown): void {
    const { widget, provider } = instance;
    if (!provider.news || widget.show !== "standby" || isTicker(widget)) return;
    const now = this.#now();
    const items = provider.news(widget, data, now);
    if (!items) return;
    const seen = instance.seen;
    const fresh = seen ? items.filter((item) => !item.quiet && !seen.has(item.key)).map((item) => item.key) : [];
    if (fresh.length > 0) instance.news = { n: (instance.news?.n ?? 0) + 1, keys: new Set(fresh) };
    const next = new Map([...(seen ?? [])].filter(([, at]) => now - at < FORGET_MS));
    for (const { key } of items) next.set(key, now);
    instance.seen = next;
  }

  // The number of the latest news, while the data still holds any of it.
  #newsOf({ widget, provider, state, news }: Instance): number | undefined {
    if (!news || !provider.news || state.status !== "ok") return undefined;
    return provider.news(widget, state.data, this.#now())?.some((item) => !item.quiet && news.keys.has(item.key)) ? news.n : undefined;
  }

  // Seats the guests on a page by running the screens' own fitter. The same
  // question comes every few seconds, so answers are kept until the wall moves.
  #room: Room = (page, guests, granted) => {
    const widgets = this.#pages.get(page);
    if (!widgets) return new Map();
    const items = itemsOf(widgets, (id) => {
      const guest = guests.get(id);
      if (guest) return { turn: true, ...guest };
      const { level, takes } = granted(id);
      const instance = this.#instances.get(id);
      const grow = level !== "quiet" && instance?.state.data !== undefined ? instance.provider.activity?.grow?.(instance.widget, instance.state.data) : undefined;
      return { level, takes, grow };
    });
    const key = JSON.stringify([items, this.#layouts.get(page)]);
    let layout = this.#fits.get(key);
    if (layout === undefined) {
      if (this.#fits.size > 200) this.#fits.clear();
      layout = fit(items, this.#layouts.get(page));
      this.#fits.set(key, layout);
    }
    const seats = new Map<string, Place>();
    for (const [id, { takes }] of guests) if (!takes && layout?.[id]) seats.set(id, layout[id]);
    return seats;
  };

  // Nothing on the tile worth looking at, from fresh data only: a tile that
  // is failing says something is wrong, and is never taken.
  #isIdle(instance: Instance): boolean {
    const idle = instance.provider.idle;
    return idle !== undefined && instance.state.status === "ok" && idle(instance.widget, instance.state.data, this.#now());
  }

  // The state a screen gets for a grant: its level, whether it is a
  // spotlight, and the size the busy tile asks for.
  #granted(instance: Instance, state: WidgetState, grant: Grant): WidgetState {
    const next = { ...state };
    delete next.level;
    delete next.grow;
    delete next.spotlight;
    delete next.takes;
    delete next.turn;
    delete next.seat;
    delete next.next;
    if (grant.level !== "quiet") next.level = grant.level;
    if (grant.spotlight) next.spotlight = true;
    if (grant.takes) next.takes = grant.takes;
    if (grant.turn) next.turn = grant.turn;
    if (grant.seat) next.seat = grant.seat;
    if (grant.next) next.next = grant.next;
    const grow = grant.level !== "quiet" && state.data !== undefined ? instance.provider.activity?.grow?.(instance.widget, state.data) : undefined;
    if (grow) next.grow = grow;
    return next;
  }

  // Asks the director what each tile gets now, and pushes every change.
  #direct(): void {
    const now = this.#now();
    const wants = new Map(
      [...this.#instances].map(([id, instance]): [string, Want] => {
        const want: Want = { level: instance.wanted, spotlight: this.#canShow(instance) };
        if (instance.provider.spotlight?.inPlace) want.inPlace = true;
        if (this.#isIdle(instance)) want.idle = true;
        const standby = this.#candidates.get(id);
        if (standby) {
          want.standby = standby;
          if (this.#hasTurn(instance)) want.turn = true;
          const news = this.#newsOf(instance);
          if (news !== undefined) want.news = news;
        }
        return [id, want];
      }),
    );
    const grants = this.#director.step(wants, now, this.#room);
    this.#remember(grants);
    for (const [id, grant] of grants) {
      const instance = this.#instances.get(id)!;
      const began = grant.spotlight && !instance.state.spotlight;
      const next = this.#granted(instance, instance.state, grant);
      if (!sameView(instance.state, next)) {
        instance.state = next;
        this.#emit(id, next);
      }
      // A spotlight may need fresh data, such as the story to show.
      if (began && instance.provider.spotlight?.start) {
        instance.provider.spotlight.start(instance.widget, instance.memory, now);
        if (!instance.running) {
          if (instance.timer) clearTimeout(instance.timer);
          void this.#run(id, instance);
        }
      }
    }
  }

  // Keeps each page's layout, so the next one moves as little as it can, as
  // the screens do.
  #remember(grants: ReadonlyMap<string, Grant>): void {
    for (const [page, widgets] of this.#pages) {
      if (![...this.#candidates.keys()].some((id) => id.startsWith(`${page}.`))) continue;
      const items = itemsOf(widgets, (id) => {
        const grant = grants.get(id);
        const instance = this.#instances.get(id);
        if (!grant || !instance) return undefined;
        const grow = grant.level !== "quiet" && instance.state.data !== undefined ? instance.provider.activity?.grow?.(instance.widget, instance.state.data) : undefined;
        return { ...grant, grow };
      });
      const key = JSON.stringify(items);
      if (this.#fitted.get(page) === key) continue;
      const layout = fit(items, this.#layouts.get(page));
      if (layout) this.#layouts.set(page, layout);
      else this.#layouts.delete(page);
      this.#fitted.set(page, key);
    }
  }

  // Levels that age out, such as a top story, or wait out a rise or settle
  // time, change between fetches, so they are checked on a timer.
  #recheck(): void {
    for (const instance of this.#instances.values()) {
      if (instance.state.status !== "loading") this.#want(instance, instance.state);
    }
    this.#direct();
  }

  #watchLevels(): void {
    const wanted = [...this.#instances.values()].some((i) => i.provider.activity || i.provider.spotlight || i.widget.show === "standby");
    if (wanted && !this.#tick) {
      this.#tick = setInterval(() => this.#recheck(), LEVEL_TICK_MS);
      this.#tick.unref?.();
    } else if (!wanted && this.#tick) {
      clearInterval(this.#tick);
      this.#tick = null;
    }
  }

  #start(id: string, widget: Widget): void {
    const own = this.#providers[widget.type] as Provider | undefined;
    const provider = own && (own.enabled?.(widget) ?? true) ? own : STILL;
    const every = Math.max(1000, provider.every(widget));
    const instance: Instance = {
      key: keyOf(widget),
      widget,
      provider,
      state: { status: "loading", every },
      timer: null,
      stop: new AbortController(),
      memory: new Map(),
      raw: "quiet",
      rawSince: this.#now(),
      wanted: "quiet",
      running: false,
      again: false,
      seen: null,
      news: null,
    };
    this.#instances.set(id, instance);
    this.#watchLevels();
    this.#emit(id, instance.state);
    provider.listen?.(widget, { signal: instance.stop.signal, memory: instance.memory, wake: () => this.#wake(id, instance) });
    void this.#run(id, instance);
  }

  // A check now, for a provider whose open connection heard news.
  #wake(id: string, instance: Instance): void {
    if (this.#instances.get(id) !== instance || instance.state.status === "loading") return;
    this.#again(id, instance);
  }

  // Checks now, or as soon as the check under way is done.
  #again(id: string, instance: Instance): void {
    if (instance.running) {
      instance.again = true;
      return;
    }
    if (instance.timer) clearTimeout(instance.timer);
    void this.#run(id, instance);
  }

  #stop(id: string): void {
    const instance = this.#instances.get(id);
    if (!instance) return;
    instance.stop.abort();
    if (instance.timer) clearTimeout(instance.timer);
    this.#instances.delete(id);
    this.#watchLevels();
  }

  async #run(id: string, instance: Instance): Promise<void> {
    const { every } = instance.state;
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(new DOMException("No answer in time", "TimeoutError")), Math.min(every, MAX_FETCH_MS));
    const signal = AbortSignal.any([instance.stop.signal, timeout.signal]);
    let next: WidgetState;
    instance.running = true;
    try {
      const data = await within(signal, instance.provider.fetch(instance.widget, signal, instance.memory));
      next = { status: "ok", data, updatedAt: new Date(this.#now()).toISOString(), every };
    } catch (error) {
      const message = describe(error, signal);
      const last = instance.state;
      next = last.data === undefined
        ? { status: "error", error: message, every }
        : { status: "stale", data: last.data, updatedAt: last.updatedAt, error: message, every };
    } finally {
      clearTimeout(timer);
      instance.running = false;
    }
    // The widget was removed or changed while the fetch ran.
    if (this.#instances.get(id) !== instance) return;
    this.#want(instance, next);
    if (next.status === "ok") this.#learn(instance, next.data);
    // The tile keeps its grant until the director changes it.
    next = this.#granted(instance, next, {
      level: instance.state.level ?? "quiet",
      spotlight: instance.state.spotlight === true,
      ...(instance.state.takes && { takes: instance.state.takes }),
      ...(instance.state.turn && { turn: instance.state.turn }),
      ...(instance.state.seat && { seat: instance.state.seat }),
      ...(instance.state.next && { next: instance.state.next }),
    });
    const changed = !sameView(instance.state, next);
    instance.state = next;
    if (changed) this.#emit(id, next);
    this.#direct();
    const wait = instance.again ? 0 : next.status === "ok" && instance.provider.next ? Math.max(1000, instance.provider.next(instance.widget, next.data)) : every;
    instance.again = false;
    instance.timer = setTimeout(() => void this.#run(id, instance), wait);
  }

  #emit(id: string, state: WidgetState): void {
    for (const listener of this.#listeners) listener(id, state);
  }
}

const PLACEMENT = new Set(["id", ...Object.keys(placement("small"))]);

// A widget's settings without where and how large it sits on the wall.
const keyOf = (widget: Widget) => JSON.stringify(Object.entries(widget).filter(([name]) => !PLACEMENT.has(name)));

// Two states look the same on screen when status, data and error match. A
// fresh timestamp alone is not worth a push.
function sameView(a: WidgetState, b: WidgetState): boolean {
  return (
    a.status === b.status &&
    a.error === b.error &&
    a.level === b.level &&
    a.grow === b.grow &&
    a.spotlight === b.spotlight &&
    a.takes === b.takes &&
    a.turn === b.turn &&
    a.next === b.next &&
    JSON.stringify(a.seat) === JSON.stringify(b.seat) &&
    JSON.stringify(a.data) === JSON.stringify(b.data)
  );
}

// The tiles a standby widget may take, by index on its page: those its
// `replaces` names by type or title, in that order, or else every tile from
// the last listed up. Only tiles always on the wall in the grid count.
export function candidates(widgets: readonly Widget[], standby: number): number[] {
  const others = widgets.flatMap((widget, i) => (i !== standby && widget.show === "always" && !isTicker(widget) ? [i] : []));
  const names = widgets[standby]?.replaces;
  if (!names || names.length === 0) return others.reverse();
  const picked = names.flatMap((name) => others.filter((i) => widgets[i]!.type === name || widgets[i]!.title === name));
  return [...new Set(picked)];
}

export function describe(error: unknown, signal: AbortSignal): string {
  if (signal.aborted && signal.reason instanceof DOMException && signal.reason.name === "TimeoutError") return "No answer in time";
  if (!(error instanceof Error) || !error.message) return "The request failed";
  // Node's fetch says only "fetch failed" and keeps the socket's reason in
  // `cause`, so a tile would show "fetch failed". Name the reason instead.
  const code = socketCode(error);
  if (code) return SOCKET[code] ?? `Can't reach it (${code})`;
  if (error.message === "fetch failed") return "Can't reach it";
  return error.message;
}

// The socket errors an unreachable service gives, in words for the tile.
const SOCKET: Record<string, string> = {
  ECONNREFUSED: "Refused the connection",
  ECONNRESET: "Dropped the connection",
  ENOTFOUND: "Name not found",
  EAI_AGAIN: "Name not found",
  EHOSTUNREACH: "Can't reach its address",
  ENETUNREACH: "Can't reach its address",
  ETIMEDOUT: "No answer in time",
  UND_ERR_CONNECT_TIMEOUT: "No answer in time",
  CERT_HAS_EXPIRED: "Its certificate has expired",
  DEPTH_ZERO_SELF_SIGNED_CERT: "Its certificate is self-signed",
  SELF_SIGNED_CERT_IN_CHAIN: "Its certificate is self-signed",
};

function socketCode(error: Error): string | undefined {
  for (let at: unknown = error; at instanceof Error; at = at.cause) {
    const code = (at as Error & { code?: unknown }).code;
    if (typeof code === "string" && (code in SOCKET || code.startsWith("E"))) return code;
  }
  return undefined;
}
