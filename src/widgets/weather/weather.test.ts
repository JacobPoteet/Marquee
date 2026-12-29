import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parseConfig } from "../../server/config.ts";
import type { WidgetOf } from "../schemas.ts";
import { condition, intensity } from "./conditions.ts";
import type { Location } from "./location.ts";
import { forecast } from "./openmeteo.ts";
import { clockProvider } from "./provider.ts";

// A fake Open-Meteo. Hourly data starts two hours before "now" so the
// forecast has to skip them; New York's offset tests the day labels.
const NOW = Date.UTC(2026, 11, 14, 22, 30); // 5:30 pm in New York
const hour0 = Date.UTC(2026, 11, 14, 20) / 1000;
let lastQuery: URLSearchParams;
let mode: "ok" | "bad" | "broken" = "ok";

let server: Server;
let base = "";

beforeAll(async () => {
  server = createServer((request, response) => {
    lastQuery = new URL(request.url!, "http://x").searchParams;
    if (mode === "bad") return response.writeHead(400, { "content-type": "application/json" }).end(JSON.stringify({ error: true, reason: "Latitude must be in range of -90 to 90°." }));
    if (mode === "broken") return response.writeHead(200, { "content-type": "application/json" }).end("{}");
    const hours = Array.from({ length: 30 }, (_, i) => hour0 + i * 3600);
    const days = Array.from({ length: 6 }, (_, i) => Date.UTC(2026, 11, 14 + i, 5) / 1000); // local midnight, as unix
    response.writeHead(200, { "content-type": "application/json" }).end(
      JSON.stringify({
        utc_offset_seconds: -5 * 3600,
        current: { temperature_2m: 41.4, apparent_temperature: 35.6, weather_code: 3, is_day: 0, wind_speed_10m: 8.2, relative_humidity_2m: 71 },
        hourly: {
          time: hours,
          temperature_2m: hours.map((_, i) => 45 - i * 0.5),
          weather_code: hours.map((_, i) => (i < 5 ? 3 : 61)),
          is_day: hours.map(() => 0),
          precipitation_probability: hours.map((_, i) => (i < 5 ? 10 : null)),
        },
        daily: {
          time: days,
          temperature_2m_max: [45.2, 50, 38, 33, 40, 42],
          temperature_2m_min: [33.4, 36, 28, 20, 30, 31],
          weather_code: [3, 61, 71, 0, 2, 45],
          precipitation_probability_max: [15, 80, 60, 0, null, 5],
        },
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1/forecast`;
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});

afterAll(() => {
  vi.useRealTimers();
  server.close();
});

const place: Location = { latitude: 40.71, longitude: -74.01, units: "fahrenheit", every: 10 };
const signal = () => new AbortController().signal;

describe("forecast", () => {
  it("reads now, today's range, the next 24 hours from the current one and ten days", async () => {
    mode = "ok";
    const data = await forecast(place, signal(), base);
    expect(data.now).toEqual({ temp: 41, feels: 36, code: 3, day: false, wind: 8, humidity: 71 });
    expect(data.today).toEqual({ high: 45, low: 33, rain: 15 });
    expect(data.hours).toHaveLength(24);
    expect(data.hours[0]!.at).toBe(new Date(Date.UTC(2026, 11, 14, 22)).toISOString());
    expect(data.hours[3]).toMatchObject({ code: 61, rain: 0 });
    expect(data.days.map((d) => d.date)).toEqual(["2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19"]);
    expect(lastQuery.get("forecast_days")).toBe("11");
    expect(data.days[3]!.rain).toBe(0);
    expect(data.units).toBe("F");
    expect(lastQuery.get("temperature_unit")).toBe("fahrenheit");
    expect(lastQuery.get("timezone")).toBe("auto");
  });

  it("asks for celsius and km/h when the place uses them", async () => {
    const data = await forecast({ ...place, units: "celsius" }, signal(), base);
    expect(lastQuery.get("temperature_unit")).toBe("celsius");
    expect(lastQuery.get("wind_speed_unit")).toBe("kmh");
    expect([data.units, data.wind]).toEqual(["C", "km/h"]);
  });

  it("passes Open-Meteo's reason on, and names an incomplete answer", async () => {
    mode = "bad";
    await expect(forecast(place, signal(), base)).rejects.toThrow("Open-Meteo: Latitude must be in range");
    mode = "broken";
    await expect(forecast(place, signal(), base)).rejects.toThrow("incomplete forecast");
    mode = "ok";
  });

  it("names a forecast it cannot reach", async () => {
    await expect(forecast(place, signal(), "http://127.0.0.1:9/v1/forecast")).rejects.toThrow("Can't reach Open-Meteo");
  });
});

describe("conditions", () => {
  it("grades rain and snow light, moderate or heavy for the living sky", () => {
    expect([61, 63, 65].map(intensity)).toEqual(["light", "moderate", "heavy"]);
    expect([71, 73, 75].map(intensity)).toEqual(["light", "moderate", "heavy"]);
    expect([51, 80, 82, 99].map(intensity)).toEqual(["light", "light", "heavy", "heavy"]);
    expect(intensity(3)).toBe("moderate");
  });

  it("names every WMO code Open-Meteo sends, and an unknown one plainly", () => {
    for (const code of [0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99]) {
      expect(condition(code).words).not.toBe("Unsettled");
    }
    expect(condition(42)).toEqual({ words: "Unsettled", icon: "cloudy" });
  });
});

describe("config", () => {
  function clock(fields: string) {
    const result = parseConfig(`pages: [{ name: Home, widgets: [{ type: clock${fields} }] }]`, {});
    if (!result.ok) throw new Error(result.errors.join("; "));
    return result.config.pages[0]!.widgets[0] as WidgetOf<"clock">;
  }

  it("fetches for a clock only when it has a place", () => {
    expect(clockProvider.enabled!(clock(""))).toBe(false);
    expect(clockProvider.enabled!(clock(", weather: { latitude: 40.7, longitude: -74 }"))).toBe(true);
  });

  it("refuses a latitude off the globe", () => {
    expect(parseConfig(`pages: [{ name: Home, widgets: [{ type: weather, latitude: 140, longitude: 0 }] }]`, {}).ok).toBe(false);
  });
});

describe("example", () => {
  it("parses the commented weather block in config.example once uncommented", async () => {
    const { exampleWithWidget } = await import("../example.ts");
    const result = parseConfig(exampleWithWidget("weather"), {});
    expect(result.ok && result.config.pages[0]!.widgets.some((w) => w.type === "weather")).toBe(true);
  });
});

describe("clock forecast spotlight", () => {
  const clock = (extra: string) => {
    const result = parseConfig(`pages: [{ name: Home, widgets: [{ type: clock, weather: { latitude: 40.7, longitude: -74 }${extra} }] }]`, {});
    if (!result.ok) throw new Error(result.errors.join("; "));
    return result.config.pages[0]!.widgets[0] as WidgetOf<"clock">;
  };
  const spot = clockProvider.spotlight!;

  it("offers a large clock's forecast, the hours one turn and the days the next", () => {
    const memory = new Map<string, unknown>();
    const large = clock("");
    expect(spot.has(large, {} as never, memory, 0)).toBe(true);
    spot.start!(large, memory, 0);
    expect(memory.get("forecast")).toBe("hourly");
    spot.start!(large, memory, 0);
    expect(memory.get("forecast")).toBe("days");
    spot.start!(large, memory, 0);
    expect(memory.get("forecast")).toBe("hourly");
  });

  it("keeps to one forecast when asked, and offers none on a small clock or with forecast: none", () => {
    const memory = new Map<string, unknown>();
    const days = clock(", forecast: days");
    spot.start!(days, memory, 0);
    spot.start!(days, memory, 0);
    expect(memory.get("forecast")).toBe("days");
    expect(spot.has(clock(", size: small"), {} as never, new Map(), 0)).toBe(false);
    expect(spot.has(clock(", forecast: none"), {} as never, new Map(), 0)).toBe(false);
  });
});
