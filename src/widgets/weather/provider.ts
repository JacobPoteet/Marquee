import type { Provider } from "../provider.ts";
import type { WidgetOf } from "../schemas.ts";
import type { WeatherData } from "./location.ts";
import { forecast } from "./openmeteo.ts";

// WMO codes from drizzle up are rain, snow or storms.
const WET = 51;

export const weatherProvider: Provider<WidgetOf<"weather">> = {
  every: (widget) => widget.every * 60_000,
  // On a still wall, the forecast days, when rain or snow is on the way.
  spotlight: { has: (_widget, data) => (data as WeatherData).days.slice(0, 5).some((d) => d.code >= WET) },
  fetch: (widget, signal) => forecast(widget, signal),
};

// The clock fetches only when it has a `weather` place.
export const clockProvider: Provider<WidgetOf<"clock">> = {
  enabled: (widget) => widget.weather !== undefined,
  every: (widget) => (widget.weather?.every ?? 10) * 60_000,
  fetch: (widget, signal) => forecast(widget.weather!, signal),
};
