import { parseConfig } from "../../src/server/config.ts";
import { WidgetRuntime } from "../../src/server/runtime.ts";
import type { ConfigState, WidgetStates } from "../../src/shared/schema.ts";
import type { Provider, Providers, WidgetState } from "../../src/widgets/provider.ts";
import { providers as real } from "../../src/widgets/providers.ts";
import type { Widget } from "../../src/widgets/schemas.ts";
import { events, outageEnded, sample, type EventName, type Switches } from "./data.ts";
import initial from "./dashboard.yaml?raw";

// Marquee's server, run in the browser. The config parser, the widget runtime
// and the director are the real ones from src/server; each provider keeps its
// own activity and spotlight rules. Only `fetch` changes: it answers with the
// sample data in data.ts instead of calling an API.

// The demo runs ten times faster than a real wall, to match the director's
// gap and hold in dashboard.yaml.
const SPEED = 10;
// How often each widget "checks". Real widgets wait 5 s to 10 min.
const EVERY_MS = 2_000;

export type LogEntry = { at: number; text: string; kind: "event" | "grant" | "config" };

type Listener = {
  config: (state: ConfigState) => void;
  widget: (id: string, state: WidgetState) => void;
};

const faster = (ms: number | undefined) => (ms === undefined ? undefined : ms / SPEED);

class DemoServer {
  text = initial;
  state: ConfigState = { config: null, errors: ["Not loaded yet"], loadedAt: new Date(0).toISOString() };
  switches = Object.fromEntries(Object.keys(events).map((name) => [name, null])) as Switches;
  log: LogEntry[] = [];
  #wakes = new Set<() => void>();
  #listeners = new Set<Listener>();
  #logListeners = new Set<(entry: LogEntry) => void>();
  #runtime: WidgetRuntime;
  #levels = new Map<string, string>();
  #names: string[] = [];
  #standby = new Set<number>();

  constructor() {
    const providers: Providers = {};
    for (const [type, provider] of Object.entries(real) as Array<[string, Provider]>) {
      const { activity } = provider;
      (providers as Record<string, Provider>)[type] = {
        ...provider,
        every: () => EVERY_MS,
        next: undefined,
        asset: undefined,
        activity: activity && { ...activity, rise: faster(activity.rise), settle: faster(activity.settle) },
        // Flicking a switch again is news again.
        news: provider.news && ((widget, data, now) => provider.news!(widget, data, now)?.map((item) => ({ ...item, key: `${item.key} ${this.switches.pull} ${this.switches.crowd} ${this.switches.imported}` })) ?? null),
        listen: (_widget, { signal, wake }) => {
          this.#wakes.add(wake);
          signal.addEventListener("abort", () => this.#wakes.delete(wake));
        },
        fetch: async (widget: Widget, _signal, memory) => sample(widget, this.switches, Date.now(), memory),
      };
    }
    this.#runtime = new WidgetRuntime(providers);
    this.#runtime.subscribe((id, state) => {
      this.#note(id, state);
      for (const listener of this.#listeners) listener.widget(id, state);
    });
    this.load(initial);
  }

  // Like a save of dashboard.yaml: a file that fails to parse keeps the last
  // good config on the wall, with the errors beside it.
  load(text: string): void {
    this.text = text;
    const result = parseConfig(text, {});
    if (result.ok) {
      this.state = { config: result.clientConfig, errors: [], loadedAt: new Date().toISOString() };
      this.#names = result.config.pages[0]?.widgets.map((w) => w.title ?? label[w.type] ?? w.type) ?? [];
      this.#standby = new Set(result.config.pages[0]?.widgets.flatMap((w, i) => (w.show === "standby" ? [i] : [])) ?? []);
      this.#runtime.apply(result.config);
    } else {
      this.state = { config: this.state.config, errors: result.errors, loadedAt: new Date().toISOString() };
      this.#write({ at: Date.now(), kind: "config", text: `dashboard.yaml has a problem, so the wall keeps its last good layout` });
    }
    for (const listener of this.#listeners) listener.config(this.state);
  }

  get widgets(): WidgetStates {
    return this.#runtime.states;
  }

  set(name: EventName, on: boolean): void {
    if ((this.switches[name] !== null) === on) return;
    if (name === "outage" && !on) outageEnded(Date.now());
    this.switches[name] = on ? Date.now() : null;
    if (name === "watch" && !on) this.switches.watch2 = null;
    if (name === "watch2" && on && this.switches.watch === null) this.switches.watch = Date.now();
    this.#write({ at: Date.now(), kind: "event", text: on ? events[name] : `${undone[name]}` });
    // The widgets look again at once, the way a socket wakes a real check.
    for (const wake of this.#wakes) wake();
  }

  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  onLog(listener: (entry: LogEntry) => void): () => void {
    this.#logListeners.add(listener);
    return () => this.#logListeners.delete(listener);
  }

  // A line in the director's log for each level it grants.
  #note(id: string, state: WidgetState): void {
    const index = Number(id.split(".")[1]);
    if (this.#standby.has(index)) return this.#noteStandby(id, index, state);
    const level = state.spotlight ? "spotlight" : (state.level ?? "quiet");
    const before = this.#levels.get(id) ?? "quiet";
    if (level === before) return;
    this.#levels.set(id, level);
    const name = this.#names[Number(id.split(".")[1])] ?? id;
    const text =
      level === "alert"
        ? `${name} raises an alert and grows at once`
        : level === "active"
          ? `${name} gets its turn to grow`
          : level === "spotlight"
            ? `The wall has been still, so ${name} takes the spotlight`
            : before === "spotlight"
              ? `${name} hands back the spotlight`
              : `${name} settles and gives its room back`;
    this.#write({ at: Date.now(), kind: "grant", text });
  }

  // A standby widget comes onto the wall because it is busy, has news or its
  // turn came round, in an idle tile's place or in free room.
  #noteStandby(id: string, index: number, state: WidgetState): void {
    const where = state.level || state.turn ? `${state.turn ?? "on"}:${state.takes ?? ""}` : "off";
    const before = this.#levels.get(id) ?? "off";
    if (before === where) return;
    this.#levels.set(id, where);
    const name = this.#names[index] ?? id;
    const taken = state.takes ? this.#names[Number(state.takes.split(".")[1])] : undefined;
    // News that has had its turn stays up as an ordinary one.
    if (before.startsWith("new:") && state.turn === "turn") return;
    const place = taken ? `in the idle ${taken} tile's place` : state.turn ? "in free room" : "and quiet tiles shrink to make room";
    const text =
      where === "off" ? `${name} goes back on standby` : state.turn === "new" ? `${name} has something new and comes up ${place}` : state.turn ? `${name} takes its turn ${place}` : `${name} comes onto the wall ${place}`;
    this.#write({ at: Date.now(), kind: "grant", text });
  }

  #write(entry: LogEntry): void {
    this.log = [...this.log.slice(-49), entry];
    for (const listener of this.#logListeners) listener(entry);
  }
}

const label: Partial<Record<Widget["type"], string>> = {
  clock: "Clock",
  homelab: "Homelab",
  stocks: "Markets",
  tautulli: "Plex",
  news: "News",
  qbittorrent: "Downloads",
  arr: "Library",
  homebridge: "Home",
  bookmarks: "Bookmarks",
  pihole: "Pi-hole",
  proxmox: "Proxmox",
  search: "Search",
  weather: "Weather",
  sports: "Scores",
  calendar: "Calendar",
  github: "GitHub",
  lunchspecial: "Lunch Special",
};

const undone: Record<EventName, string> = {
  outage: "The NAS answers again",
  watch: "Plex stops playing",
  watch2: "The second viewer leaves",
  download: "The download finishes",
  breaking: "The story drops off",
  imported: "The import gets old",
  leak: "The leak sensor dries out",
  hot: "Proxmox cools down",
  game: "The final whistle",
  meeting: "The call is over",
  pull: "The pull request merges",
  crowd: "The lunch rush ends",
};

export const server = new DemoServer();
