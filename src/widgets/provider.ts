import type { Widget, WidgetType, WidgetOf } from "./schemas.ts";

// A provider is the server half of a widget that shows live data. The server
// calls `fetch` every `every(widget)` milliseconds for each widget of its type,
// and sends the result to every open screen. `fetch` returns only what the
// tile shows, never a credential. `memory` belongs to one widget on the wall
// and lasts until its config changes, for anything a provider must remember
// between fetches, such as a history of checks.
export type Provider<W extends Widget = Widget> = {
  // False when this widget needs no data, such as a clock without weather.
  // Such a widget gets no timer and no state, and its tile shows no loading.
  enabled?: (widget: W) => boolean;
  every: (widget: W) => number;
  // After a fetch that worked, how long to wait before the next one, when it
  // depends on what came back, such as quotes that refresh faster while a
  // market is open. Defaults to `every`; a failed fetch always waits `every`.
  next?: (widget: W, data: unknown) => number;
  fetch: (widget: W, signal: AbortSignal, memory: Map<string, unknown>) => Promise<unknown>;
  // Config keys the browser must never see, such as `key`, `password` or a
  // nested `sonarr.key`, or `clients.*.password` for every item of a list.
  // Values written as ${NAME} are stripped too, whatever their key.
  secret?: readonly string[];
  // Files the tile shows that need a credential to fetch, such as posters
  // behind an API key. A screen asks for /api/widgets/<id>/assets/<name>,
  // and the provider fetches it with the widget's own credentials. Return
  // null for a name the provider did not hand out itself.
  asset?: (widget: W, name: string, signal: AbortSignal, memory: Map<string, unknown>) => Promise<Asset | null>;
};

export type Asset = { body: Uint8Array<ArrayBuffer>; type: string };

export type Providers = { [T in WidgetType]?: Provider<WidgetOf<T>> };

// The status of one widget's data, as the screen receives it.
//   loading: no result yet
//   ok:      the last fetch worked
//   stale:   the last fetch failed; `data` is the last good result
//   error:   it has never worked, or the data is gone; `error` says why
export type WidgetState = {
  status: "loading" | "ok" | "stale" | "error";
  data?: unknown;
  error?: string;
  // When `data` was fetched, as an ISO time.
  updatedAt?: string;
  every: number;
};
