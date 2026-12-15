// WMO weather codes, as Open-Meteo reports them, in words and as one of a
// few line icons.

export type Icon = "clear" | "partly" | "cloudy" | "fog" | "drizzle" | "rain" | "snow" | "storm";

const table: Array<[codes: number[], words: string, icon: Icon]> = [
  [[0], "Clear", "clear"],
  [[1], "Mostly clear", "partly"],
  [[2], "Partly cloudy", "partly"],
  [[3], "Cloudy", "cloudy"],
  [[45, 48], "Fog", "fog"],
  [[51, 53, 55], "Drizzle", "drizzle"],
  [[56, 57], "Freezing drizzle", "drizzle"],
  [[61], "Light rain", "rain"],
  [[63], "Rain", "rain"],
  [[65], "Heavy rain", "rain"],
  [[66, 67], "Freezing rain", "rain"],
  [[71], "Light snow", "snow"],
  [[73], "Snow", "snow"],
  [[75], "Heavy snow", "snow"],
  [[77], "Snow grains", "snow"],
  [[80, 81], "Showers", "rain"],
  [[82], "Heavy showers", "rain"],
  [[85, 86], "Snow showers", "snow"],
  [[95], "Thunderstorm", "storm"],
  [[96, 99], "Thunderstorm with hail", "storm"],
];

// How hard rain or snow comes down, from the WMO code: the living sky draws
// more drops for heavier weather.
const LIGHT = [51, 56, 61, 66, 71, 77, 80, 85];
const HEAVY = [55, 57, 65, 67, 75, 82, 86, 96, 99];
export function intensity(code: number): "light" | "moderate" | "heavy" {
  return LIGHT.includes(code) ? "light" : HEAVY.includes(code) ? "heavy" : "moderate";
}

export function condition(code: number): { words: string; icon: Icon } {
  const row = table.find(([codes]) => codes.includes(code));
  return row ? { words: row[1], icon: row[2] } : { words: "Unsettled", icon: "cloudy" };
}
