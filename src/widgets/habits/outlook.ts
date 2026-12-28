import type { Place } from "../../shared/sun.ts";

// The forecast for going outside, hour by hour, from Open-Meteo. The clock's
// forecast has no wind chill or gusts, which decide a winter walk.

const API = "https://api.open-meteo.com/v1/forecast";

// One hour's weather. Always in °F and mph; what a tile shows is turned into
// its own unit at the end.
export type Span = { from: number; to: number; feels: number; code: number; chance: number; gust: number };

type Answer = {
  hourly?: { time: number[]; apparent_temperature: Array<number | null>; precipitation_probability: Array<number | null>; weather_code: Array<number | null>; wind_gusts_10m: Array<number | null> };
  reason?: string;
};

const HOUR = 3_600_000;

export async function outlook(place: Place, signal: AbortSignal, base = API): Promise<Span[]> {
  const url = new URL(base);
  url.search = new URLSearchParams({
    latitude: String(place.latitude),
    longitude: String(place.longitude),
    hourly: "apparent_temperature,precipitation_probability,weather_code,wind_gusts_10m",
    past_hours: "2",
    forecast_hours: "26",
    temperature_unit: "fahrenheit",
    wind_speed_unit: "mph",
    timeformat: "unixtime",
  }).toString();
  const response = await fetch(url, { signal, headers: { accept: "application/json" } });
  const body = (await response.json().catch(() => ({}))) as Answer;
  if (!response.ok) throw new Error(body.reason ? `Open-Meteo: ${body.reason}` : `Open-Meteo answered ${response.status}`);
  if (!body.hourly) throw new Error("Open-Meteo sent an incomplete forecast");
  return spansOf(body.hourly);
}

// Open-Meteo gives rain, its chance and gusts for the hour that ends at each
// time, and the temperature at that time. So the hour from 2 to 3 is the
// entry for 3, and it feels like the average of 2 and 3.
export function spansOf(hourly: NonNullable<Answer["hourly"]>): Span[] {
  const spans: Span[] = [];
  for (let i = 1; i < hourly.time.length; i++) {
    const before = hourly.apparent_temperature[i - 1];
    const after = hourly.apparent_temperature[i];
    const code = hourly.weather_code[i];
    if (before == null || after == null || code == null) continue;
    const to = hourly.time[i]! * 1000;
    spans.push({ from: to - HOUR, to, feels: (before + after) / 2, code, chance: hourly.precipitation_probability[i] ?? 0, gust: hourly.wind_gusts_10m[i] ?? 0 });
  }
  return spans;
}
