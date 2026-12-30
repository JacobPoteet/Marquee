import type { Recap } from "../shared/daily.ts";
import type { Place } from "../shared/layout.ts";
import type { DataFor } from "./data.ts";
import type { TileSize } from "./placement.ts";
import type { Widget, WidgetType, WidgetOf } from "./schemas.ts";

// A provider of one type stands in a list of all of them, which only `any`
// allows: its rules take their own data and nobody else's.
// oxlint-disable-next-line typescript/no-explicit-any
type Any = any;

// A provider is the server half of a widget that shows live data. The server
// calls `fetch` every `every(widget)` milliseconds for each widget of its type,
// and sends the result to every open screen. `fetch` returns only what the
// tile shows, never a credential. `memory` belongs to one widget on the wall
// and lasts until its config changes, for anything a provider must remember
// between fetches, such as a history of checks.
//
// `D` is the data itself, from data.ts. The runtime handles every type's, so
// there it is anything.
export type Provider<W extends Widget = Widget, D = Widget extends W ? Any : DataFor<W>> = {
  // False when this widget needs no data, such as a clock without weather.
  // Such a widget gets no timer and no state, and its tile shows no loading.
  enabled?: (widget: W) => boolean;
  every: (widget: W) => number;
  // After a fetch that worked, how long to wait before the next one, when it
  // depends on what came back, such as quotes that refresh faster while a
  // market is open. Defaults to `every`; a failed fetch always waits `every`.
  next?: (widget: W, data: D) => number;
  fetch: (widget: W, signal: AbortSignal, memory: Map<string, unknown>) => Promise<D>;
  // Config keys the browser must never see, such as `key`, `password` or a
  // nested `sonarr.key`, or `clients.*.password` for every item of a list.
  // Values written as ${NAME} are stripped too, whatever their key.
  secret?: readonly string[];
  // How to come by each path in `secret`, so Marquee can ask for it, test it
  // and keep it in .env. A test fails for a secret with no entry here.
  keys?: readonly KeyNeed<D>[];
  // Files the tile shows that need a credential to fetch, such as posters
  // behind an API key. A screen asks for /api/widgets/<id>/assets/<name>,
  // and the provider fetches it with the widget's own credentials. Return
  // null for a name the provider did not hand out itself.
  asset?: (widget: W, name: string, signal: AbortSignal, memory: Map<string, unknown>) => Promise<Asset | null>;
  // Something a press on the tile does upstream, such as merging a pull
  // request. `name` comes from a browser, so act only on what `data`, the last
  // good result, offered. Throw the words to show when it fails; a check
  // follows either way.
  act?: (widget: W, name: string, data: D, signal: AbortSignal, memory: Map<string, unknown>) => Promise<void>;
  // A connection the widget keeps open beside its checks, such as a feed of
  // camera events. Called once as the widget starts; `signal` aborts when it
  // stops or its config changes. `wake` asks for a check now rather than at
  // the next one, for news that should not wait.
  listen?: (widget: W, context: { signal: AbortSignal; memory: Map<string, unknown>; wake: () => void }) => void;
  // How busy the widget is, from its data, so its tile can grow while
  // something happens. Widgets without it stay quiet.
  activity?: Activity<W, D>;
  // What the widget can show off when the wall has been still.
  spotlight?: Spotlight<W, D>;
  // Whether the tile has nothing worth looking at right now, such as Plex
  // with nobody watching or markets that are shut, so a standby widget may
  // take its place. Widgets without it are never taken.
  idle?: (widget: W, data: D, now: number) => boolean;
  // Whether a standby widget has something worth a turn on the wall, such as
  // a calendar with an event coming up. Without it, a widget has unless `idle`.
  turn?: (widget: W, data: D, now: number) => boolean;
  // What is worth telling someone about, by keys that stay the same from one
  // check to the next, such as a pull request's address. A key the runtime
  // has not seen before puts a standby widget at the front of the line, for as
  // long as the list still holds it. The first check only learns the keys, so
  // a restart makes nothing new. `quiet` keys are learned and never news: an
  // event next week that will one day be an event today. Null skips a check
  // that saw only part of the picture, so the rest is not news a check later.
  news?: (widget: W, data: D, now: number) => News[] | null;
  // What happened between two times, in ms, for the daily page's look back at
  // the night. Asked only as the page opens, so it may call upstream, or read
  // what `memory` kept.
  recap?: (widget: W, night: { since: number; until: number; data: D | undefined; memory: Map<string, unknown>; signal: AbortSignal }) => Recap[] | Promise<Recap[]>;
};

// One credential a widget takes.
export type KeyNeed<D = Any> = {
  // As in `secret`.
  path: string;
  // The name it is kept under in .env. With `named`, the name of the row it
  // sits in follows, as in CAL_HOME.
  env: string;
  named?: boolean;
  // Follows "your": "GitHub token".
  label: string;
  // Where to get it, in a sentence or two, and the page that has it.
  from: string;
  link?: string;
  // The widget runs without it.
  optional?: boolean;
  // Not hidden as it is typed, such as a username.
  plain?: boolean;
  // What is wrong with this key, from data the widget fetched with it, for a
  // widget that shows the rest when one part fails. `path` is where the key
  // sits, with the row's number in place of `*`.
  failed?: (data: D, path: string[]) => string | null;
};

export type News = { key: string; quiet?: boolean };

// quiet: the tile keeps its configured size.
// active: something is happening, such as a stream; the tile may grow.
// alert: something broke; it outranks active when room runs short.
export const levels = ["quiet", "active", "alert"] as const;
export type Level = (typeof levels)[number];

export type Activity<W extends Widget = Widget, D = Any> = {
  // The level the data shows right now. `now` is the server's clock in ms.
  // The runtime calls it after each fetch and every few seconds between,
  // so a level that ages out (a top story) settles without a fetch.
  level: (widget: W, data: D, now: number) => Level;
  // How long a higher level must hold before the tile grows. Default 0.
  rise?: number;
  // How long a lower level must hold before the tile shrinks back, so a
  // flapping service never makes the wall pulse. Default 0.
  settle?: number;
  // The size the busy tile wants for this data, when it is not the usual
  // `busy: auto` size: one Plex stream wants a wide tile, not a large one.
  // Only `busy: auto` follows it, and only when it is larger than `size`,
  // except on standby, where it is the size the busy tile comes onto the wall at.
  grow?: (widget: W, data: D) => TileSize | undefined;
};

// Something a widget can show off: the director grows its tile for a couple
// of minutes when the wall has been still, or, `inPlace`, gives it a turn
// every few minutes at the size it has.
export type Spotlight<W extends Widget = Widget, D = Any> = {
  // Whether there is something worth showing now.
  has: (widget: W, data: D, memory: Map<string, unknown>, now: number) => boolean;
  // Called as the spotlight begins, before a fresh fetch, so the provider can
  // put what it shows into the data.
  start?: (widget: W, memory: Map<string, unknown>, now: number) => void;
  // The tile shows it without growing, such as the movers in place of the
  // quotes, so it needs no still wall and takes turns of its own.
  inPlace?: boolean;
};

export type Asset = { body: Uint8Array<ArrayBuffer>; type: string };

export type Providers = { [T in WidgetType]?: Provider<WidgetOf<T>, Any> };

// The status of one widget's data, as the screen receives it.
//   loading: no result yet
//   ok:      the last fetch worked
//   stale:   the last fetch failed; `data` is the last good result
//   error:   it has never worked, or the data is gone; `error` says why
export type WidgetState<D = unknown> = {
  status: "loading" | "ok" | "stale" | "error";
  data?: D;
  error?: string;
  // When `data` was fetched, as an ISO time.
  updatedAt?: string;
  every: number;
  // How busy the widget is, after the provider's rise and settle times.
  // Absent means quiet. A tile without fresh data is never busy.
  level?: Level;
  // The size the busy tile wants, from the provider's `grow`, while busy.
  grow?: TileSize;
  // Set while the director shows this tile off on a still wall, rather than
  // for something that happened.
  spotlight?: boolean;
  // For a standby widget on the wall: the id of the idle tile whose place it
  // takes. Absent while busy means it needs room of its own.
  takes?: string;
  // Set while a standby widget is on the wall without being busy: `new` when
  // it has news, `turn` when its turn came round. `seat` is the free cells it
  // sits in, when it took no tile's place.
  turn?: "new" | "turn";
  seat?: Place;
  // A standby widget's place in the line for the wall, from 1.
  next?: number;
};
