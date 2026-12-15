import type { Day, Hour, Location, WeatherData } from "./location.ts";

const API = "https://api.open-meteo.com/v1/forecast";

type Forecast = {
  current?: { temperature_2m: number; apparent_temperature: number; weather_code: number; is_day: number; wind_speed_10m: number; relative_humidity_2m: number };
  hourly?: { time: string[]; temperature_2m: number[]; weather_code: number[]; is_day: number[]; precipitation_probability: Array<number | null> };
  daily?: { time: string[]; temperature_2m_max: number[]; temperature_2m_min: number[]; weather_code: number[]; precipitation_probability_max: Array<number | null> };
  utc_offset_seconds?: number;
  reason?: string;
};

// One forecast call: now, the next 24 hours and ten days, in the place's own
// time zone. `base` lets tests point it at a fake.
export async function forecast(place: Location, signal: AbortSignal, base = API): Promise<WeatherData> {
  const metric = place.units === "celsius";
  const url = new URL(base);
  url.search = new URLSearchParams({
    latitude: String(place.latitude),
    longitude: String(place.longitude),
    current: "temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m,relative_humidity_2m",
    hourly: "temperature_2m,weather_code,is_day,precipitation_probability",
    daily: "temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max",
    timezone: "auto",
    forecast_days: "11",
    temperature_unit: metric ? "celsius" : "fahrenheit",
    wind_speed_unit: metric ? "kmh" : "mph",
    timeformat: "unixtime",
  }).toString();

  let response: Response;
  try {
    response = await fetch(url, { signal, headers: { accept: "application/json" } });
  } catch {
    throw new Error(signal.aborted ? "No answer in time" : "Can't reach Open-Meteo");
  }
  const body = (await response.json().catch(() => ({}))) as Forecast;
  if (!response.ok) throw new Error(body.reason ? `Open-Meteo: ${body.reason}` : `Open-Meteo answered ${response.status}`);
  const { current, hourly, daily } = body;
  if (!current || !hourly || !daily) throw new Error("Open-Meteo sent an incomplete forecast");

  // Hours from the current one onwards. Times are unix seconds.
  const nowSeconds = Date.now() / 1000;
  const first = Math.max(0, hourly.time.findIndex((t) => Number(t) + 3600 > nowSeconds));
  const hours: Hour[] = hourly.time.slice(first, first + 24).map((t, i) => ({
    at: new Date(Number(t) * 1000).toISOString(),
    temp: round(hourly.temperature_2m[first + i]!),
    code: hourly.weather_code[first + i]!,
    day: hourly.is_day[first + i] === 1,
    rain: hourly.precipitation_probability[first + i] ?? 0,
  }));
  // Dates as the place's own calendar day, so "Tuesday" is Tuesday there.
  const offset = (body.utc_offset_seconds ?? 0) * 1000;
  const days: Day[] = daily.time.map((t, i) => ({
    date: new Date(Number(t) * 1000 + offset).toISOString().slice(0, 10),
    high: round(daily.temperature_2m_max[i]!),
    low: round(daily.temperature_2m_min[i]!),
    code: daily.weather_code[i]!,
    rain: daily.precipitation_probability_max[i] ?? 0,
  }));

  return {
    now: {
      temp: round(current.temperature_2m),
      feels: round(current.apparent_temperature),
      code: current.weather_code,
      day: current.is_day === 1,
      wind: round(current.wind_speed_10m),
      humidity: round(current.relative_humidity_2m),
    },
    today: { high: days[0]?.high ?? round(current.temperature_2m), low: days[0]?.low ?? round(current.temperature_2m), rain: days[0]?.rain ?? 0 },
    hours,
    days: days.slice(1, 11),
    units: metric ? "C" : "F",
    wind: metric ? "km/h" : "mph",
  };
}

const round = (n: number) => Math.round(n);
