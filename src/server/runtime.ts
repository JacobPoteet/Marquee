import { widgetId, type DashboardConfig, type WidgetStates } from "../shared/schema.ts";
import { levels, type Asset, type Level, type Provider, type Providers, type WidgetState } from "../widgets/provider.ts";
import { busySize, isTicker } from "../widgets/placement.ts";
import type { Widget } from "../widgets/schemas.ts";
import { Director, type DirectorOptions, type Grant, type Want } from "./director.ts";

// Runs every widget that has a provider. Each widget on the wall gets its own
// timer, so one slow or dead API holds up nothing else. The runtime keeps the
// last result per widget, so a screen that connects gets data at once, and it
// tells listeners only when what a screen would show has changed.

type Listener = (id: string, state: WidgetState) => void;

type Instance = {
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
};

// A fetch gets its interval to finish, but never more than 15 s.
const MAX_FETCH_MS = 15_000;
// How often levels are looked at again between fetches.
const LEVEL_TICK_MS = 5_000;

export const DIRECTOR_DEFAULTS: DirectorOptions = { gap: 20_000, idle: 10 * 60_000, hold: 2 * 60_000, turns: 8 * 60_000 };

export class WidgetRuntime {
  #providers: Providers;
  #now: () => number;
  #instances = new Map<string, Instance>();
  #listeners = new Set<Listener>();
  #tick: NodeJS.Timeout | null = null;
  #director: Director;
  // For each standby widget, the ids of the tiles it may take, in order.
  #candidates = new Map<string, string[]>();

  constructor(providers: Providers, now: () => number = Date.now) {
    this.#providers = providers;
    this.#now = now;
    this.#director = new Director(DIRECTOR_DEFAULTS, now());
  }

  // Starts, keeps or stops widgets to match a new config. A widget whose
  // config is unchanged keeps its timer and its data.
  apply(config: DashboardConfig | null): void {
    const director = config?.director;
    this.#director.options = director
      ? {
          gap: director.gap * 1000,
          idle: director.spotlight ? director.idle * 60_000 : 0,
          hold: director.hold * 60_000,
          turns: director.spotlight ? director.turns * 60_000 : 0,
        }
      : DIRECTOR_DEFAULTS;
    const wanted = new Map<string, Widget>();
    this.#candidates.clear();
    config?.pages.forEach((page, p) => {
      page.widgets.forEach((widget, w) => {
        if (widget.show === "off") return;
        const provider = this.#providers[widget.type] as Provider | undefined;
        if (provider && (provider.enabled?.(widget) ?? true)) wanted.set(widgetId(p, w), widget);
        if (widget.show === "standby") this.#candidates.set(widgetId(p, w), candidates(page.widgets, w).map((i) => widgetId(p, i)));
      });
    });

    for (const [id, instance] of this.#instances) {
      const widget = wanted.get(id);
      if (!widget || JSON.stringify(widget) !== instance.key) this.#stop(id);
    }
    for (const [id, widget] of wanted) {
      if (!this.#instances.has(id)) this.#start(id, widget);
    }
  }

  get states(): WidgetStates {
    return Object.fromEntries([...this.#instances].map(([id, instance]) => [id, instance.state]));
  }

  // A file one widget's tile shows, fetched by its provider. Null when the
  // widget, its provider's asset hook or the name is unknown.
  async asset(id: string, name: string): Promise<Asset | null> {
    const instance = this.#instances.get(id);
    if (!instance?.provider.asset) return null;
    return instance.provider.asset(instance.widget, name, AbortSignal.timeout(MAX_FETCH_MS), instance.memory);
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
  // widget can only while it rests on the wall.
  #canShow(instance: Instance): boolean {
    const spotlight = instance.provider.spotlight;
    if (!spotlight || instance.state.status !== "ok") return false;
    if (instance.widget.show === "standby") {
      if (!this.#rests(instance)) return false;
    } else if (!spotlight.inPlace && busySize(instance.widget) === null) return false;
    return spotlight.has(instance.widget, instance.state.data, instance.memory, this.#now());
  }

  // A standby widget on the wall at a size its spotlight would change, such
  // as a calendar showing only its next event.
  #rests(instance: Instance): boolean {
    const grow = instance.provider.activity?.grow;
    const { data, level } = instance.state;
    if (instance.widget.show !== "standby" || !grow || data === undefined || !level) return false;
    return grow(instance.widget, data, false) !== grow(instance.widget, data, true);
  }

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
    if (grant.level !== "quiet") next.level = grant.level;
    if (grant.spotlight) next.spotlight = true;
    if (grant.takes) next.takes = grant.takes;
    const grow = grant.level !== "quiet" && state.data !== undefined ? instance.provider.activity?.grow?.(instance.widget, state.data, grant.spotlight) : undefined;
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
        const rests = this.#rests(instance);
        if (rests) want.rests = true;
        if (this.#isIdle(instance)) want.idle = true;
        // A standby widget resting small, or shown off for a moment, squeezes
        // in beside the others rather than taking a whole tile's place.
        const standby = this.#candidates.get(id);
        if (standby && !rests && !instance.state.spotlight) want.standby = standby;
        return [id, want];
      }),
    );
    for (const [id, grant] of this.#director.step(wants, now)) {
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

  // Levels that age out, such as a top story, or wait out a rise or settle
  // time, change between fetches, so they are checked on a timer.
  #recheck(): void {
    for (const instance of this.#instances.values()) {
      if (instance.state.status !== "loading") this.#want(instance, instance.state);
    }
    this.#direct();
  }

  #watchLevels(): void {
    const wanted = [...this.#instances.values()].some((i) => i.provider.activity || i.provider.spotlight);
    if (wanted && !this.#tick) {
      this.#tick = setInterval(() => this.#recheck(), LEVEL_TICK_MS);
      this.#tick.unref?.();
    } else if (!wanted && this.#tick) {
      clearInterval(this.#tick);
      this.#tick = null;
    }
  }

  #start(id: string, widget: Widget): void {
    const provider = this.#providers[widget.type] as Provider;
    const every = Math.max(1000, provider.every(widget));
    const instance: Instance = {
      key: JSON.stringify(widget),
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
      const data = await instance.provider.fetch(instance.widget, signal, instance.memory);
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
    // The tile keeps its grant until the director changes it.
    next = this.#granted(instance, next, {
      level: instance.state.level ?? "quiet",
      spotlight: instance.state.spotlight === true,
      ...(instance.state.takes && { takes: instance.state.takes }),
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
