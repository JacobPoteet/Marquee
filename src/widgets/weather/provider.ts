import type { Provider } from "../provider.ts";
import type { WidgetOf } from "../schemas.ts";
import { forecast } from "./openmeteo.ts";

export const weatherProvider: Provider<WidgetOf<"weather">> = {
  every: (widget) => widget.every * 60_000,
  fetch: (widget, signal) => forecast(widget, signal),
};

// The clock fetches only when it has a `weather` place.
export const clockProvider: Provider<WidgetOf<"clock">> = {
  enabled: (widget) => widget.weather !== undefined,
  every: (widget) => (widget.weather?.every ?? 10) * 60_000,
  fetch: (widget, signal) => forecast(widget.weather!, signal),
};
