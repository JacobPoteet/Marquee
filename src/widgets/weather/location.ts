import { z } from "zod";

// Where the weather is for. Open-Meteo needs no key, only a place: find its
// latitude and longitude on any map, such as by right-clicking in Google Maps.
export const location = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  units: z.enum(["fahrenheit", "celsius"]).default("fahrenheit"),
  // Minutes between checks. Open-Meteo updates about every 15 minutes.
  every: z.number().min(5).default(10),
});

export type Location = z.infer<typeof location>;

export type Hour = { at: string; temp: number; code: number; day: boolean; rain: number };
export type Day = { date: string; high: number; low: number; code: number; rain: number };

// Temperatures in the chosen unit; `rain` is a chance from 0 to 100.
export type WeatherData = {
  now: { temp: number; feels: number; code: number; day: boolean; wind: number; humidity: number };
  today: { high: number; low: number; rain: number };
  hours: Hour[];
  days: Day[];
  units: "F" | "C";
  // The clock's forecast while the director shows it off: the hours or the
  // days. Only the clock sets it.
  show?: "hourly" | "days";
  wind: "mph" | "km/h";
};
