import { parseConfig } from "../../src/server/config.ts";
import { WidgetRuntime } from "../../src/server/runtime.ts";
import type { ConfigState, WidgetStates } from "../../src/shared/schema.ts";
import type { Provider, Providers, WidgetState } from "../../src/widgets/provider.ts";
import { providers as real } from "../../src/widgets/providers.ts";
import type { Widget } from "../../src/widgets/schemas.ts";
import { events, sample, type EventName, type Switches } from "./data.ts";
import { steady } from "./time.ts";
import initial from "./dashboard.yaml?raw";

// Marquee's server, run in the browser. The config parser, the widget runtime
// and the director are the real ones from src/server; each provider keeps its
// own activity and spotlight rules. Only `fetch` changes: it answers with the
// sample data in data.ts instead of calling an API.

// How often each widget "checks". Real widgets wait 5 s to 10 min.
const EVERY_MS = 2_000;

type Listener = {
  config: (state: ConfigState) => void;
  widget: (id: string, state: WidgetState) => void;
};

// The widget each event happens to.
export const widgetOf: Record<EventName, Widget["type"]> = {
  outage: "homelab",
  watch: "tautulli",
  watch2: "tautulli",
  download: "qbittorrent",
  breaking: "news",
  imported: "arr",
  leak: "homebridge",
  hot: "proxmox",
  game: "sports",
  meeting: "calendar",
  pull: "github",
  crowd: "lunchspecial",
  rally: "stocks",
  walk: "habits",
  memory: "journal",
};
const names = Object.keys(events) as EventName[];

class DemoServer {
  state: ConfigState = { config: null, errors: ["Not loaded yet"], loadedAt: new Date(0).toISOString() };
  dark = false;
  switches = Object.fromEntries(names.map((name) => [name, null])) as Switches;
  #wakes = new Set<() => void>();
  #listeners = new Set<Listener>();
  #darkListeners = new Set<(dark: boolean) => void>();
  #eventListeners = new Set<(widget: string) => void>();
  #runtime: WidgetRuntime;

  constructor() {
    const providers: Providers = {};
    for (const [type, provider] of Object.entries(real) as Array<[string, Provider]>) {
      const { activity, idle, news } = provider;
      const own = names.filter((name) => widgetOf[name] === type);
      const flicked = () => own.map((name) => this.switches[name]).join();
      (providers as Record<string, Provider>)[type] = {
        ...provider,
        every: () => EVERY_MS,
        next: undefined,
        asset: undefined,
        // Each provider's own rules, asked at the wall's time. A real wall waits
        // to be sure before a tile grows or settles; the demo answers at once.
        activity: activity && { ...activity, level: (widget, data) => activity.level(widget, data, Date.now()), rise: 0, settle: 0 },
        idle: idle && ((widget, data) => idle(widget, data, Date.now())),
        // Flicking a switch again is news again.
        news: news && ((widget, data) => news(widget, data, Date.now())?.map((item) => ({ ...item, key: `${item.key} ${flicked()}` })) ?? null),
        listen: (_widget, { signal, wake }) => {
          this.#wakes.add(wake);
          signal.addEventListener("abort", () => this.#wakes.delete(wake));
        },
        fetch: async (widget: Widget, _signal, memory) => sample(widget, this.switches, Date.now(), memory),
      };
    }
    this.#runtime = new WidgetRuntime(providers, steady);
    this.#runtime.subscribe((id, state) => {
      for (const listener of this.#listeners) listener.widget(id, state);
    });
    const result = parseConfig(initial, {});
    if (!result.ok) throw new Error(result.errors.join("\n"));
    this.state = { config: result.clientConfig, errors: [], loadedAt: new Date().toISOString() };
    this.#runtime.apply(result.config);
  }

  get widgets(): WidgetStates {
    return this.#runtime.states;
  }

  set(name: EventName, on: boolean): void {
    const next = new Set(names.filter((other) => this.switches[other] !== null));
    if (on) next.add(name);
    else next.delete(name);
    if (name === "watch" && !on) next.delete("watch2");
    if (name === "watch2" && on) next.add("watch");
    this.only([...next]);
  }

  // Switches these events on and every other one off.
  only(on: readonly EventName[]): void {
    const began: EventName[] = [];
    for (const name of names) {
      const up = this.switches[name] !== null;
      if (on.includes(name) === up) continue;
      this.switches[name] = up ? null : Date.now();
      if (!up) began.push(name);
    }
    // The widgets look again at once, the way a socket wakes a real check.
    for (const wake of this.#wakes) wake();
    for (const name of began) for (const listener of this.#eventListeners) listener(widgetOf[name]);
  }

  setDark(dark: boolean): void {
    if (dark === this.dark) return;
    this.dark = dark;
    this.state = { ...this.state, config: { ...this.state.config!, theme: dark ? "dark" : "light" } };
    for (const listener of this.#listeners) listener.config(this.state);
    for (const listener of this.#darkListeners) listener(dark);
  }

  onDark(listener: (dark: boolean) => void): void {
    this.#darkListeners.add(listener);
  }

  onEvent(listener: (widget: string) => void): void {
    this.#eventListeners.add(listener);
  }

  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
}

export const server = new DemoServer();
