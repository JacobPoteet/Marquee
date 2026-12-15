import { widgetId, type DashboardConfig, type WidgetStates } from "../shared/schema.ts";
import type { Asset, Provider, Providers, WidgetState } from "../widgets/provider.ts";
import type { Widget } from "../widgets/schemas.ts";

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
};

// A fetch gets its interval to finish, but never more than 15 s.
const MAX_FETCH_MS = 15_000;

export class WidgetRuntime {
  #providers: Providers;
  #now: () => number;
  #instances = new Map<string, Instance>();
  #listeners = new Set<Listener>();

  constructor(providers: Providers, now: () => number = Date.now) {
    this.#providers = providers;
    this.#now = now;
  }

  // Starts, keeps or stops widgets to match a new config. A widget whose
  // config is unchanged keeps its timer and its data.
  apply(config: DashboardConfig | null): void {
    const wanted = new Map<string, Widget>();
    config?.pages.forEach((page, p) => {
      page.widgets.forEach((widget, w) => {
        const provider = this.#providers[widget.type] as Provider | undefined;
        if (provider && (provider.enabled?.(widget) ?? true)) wanted.set(widgetId(p, w), widget);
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
    };
    this.#instances.set(id, instance);
    this.#emit(id, instance.state);
    void this.#run(id, instance);
  }

  #stop(id: string): void {
    const instance = this.#instances.get(id);
    if (!instance) return;
    instance.stop.abort();
    if (instance.timer) clearTimeout(instance.timer);
    this.#instances.delete(id);
  }

  async #run(id: string, instance: Instance): Promise<void> {
    const { every } = instance.state;
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(new DOMException("No answer in time", "TimeoutError")), Math.min(every, MAX_FETCH_MS));
    const signal = AbortSignal.any([instance.stop.signal, timeout.signal]);
    let next: WidgetState;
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
    }
    // The widget was removed or changed while the fetch ran.
    if (this.#instances.get(id) !== instance) return;

    const changed = !sameView(instance.state, next);
    instance.state = next;
    if (changed) this.#emit(id, next);
    const wait = next.status === "ok" && instance.provider.next ? Math.max(1000, instance.provider.next(instance.widget, next.data)) : every;
    instance.timer = setTimeout(() => void this.#run(id, instance), wait);
  }

  #emit(id: string, state: WidgetState): void {
    for (const listener of this.#listeners) listener(id, state);
  }
}

// Two states look the same on screen when status, data and error match. A
// fresh timestamp alone is not worth a push.
function sameView(a: WidgetState, b: WidgetState): boolean {
  return a.status === b.status && a.error === b.error && JSON.stringify(a.data) === JSON.stringify(b.data);
}

function describe(error: unknown, signal: AbortSignal): string {
  if (signal.aborted && signal.reason instanceof DOMException && signal.reason.name === "TimeoutError") return "No answer in time";
  if (error instanceof Error && error.message) return error.message;
  return "The request failed";
}
