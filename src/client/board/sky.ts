// The backdrop's colours through the day. Each stop names the hour (local time,
// fractional) and the sky's top and horizon colours. Between stops the colours
// blend, so the wall drifts from plum at night to peach at dawn, sea glass and
// sand at midday, and ember and violet at dusk.
type Stop = { hour: number; top: string; horizon: string };

const STOPS: Stop[] = [
  { hour: 0, top: "#1d0f2a", horizon: "#3d1a3c" },
  { hour: 5, top: "#2b1638", horizon: "#6a2c55" },
  { hour: 6.5, top: "#8a4f86", horizon: "#ffb38a" },
  { hour: 8, top: "#f0a07c", horizon: "#ffe0b4" },
  { hour: 11, top: "#79bfcf", horizon: "#efe2c2" },
  { hour: 15, top: "#6fb3c6", horizon: "#f2d6a6" },
  { hour: 17.5, top: "#e0794e", horizon: "#ffc070" },
  { hour: 19, top: "#6e2f6e", horizon: "#e4646a" },
  { hour: 20.5, top: "#34173f", horizon: "#7a2c4e" },
  { hour: 24, top: "#1d0f2a", horizon: "#3d1a3c" },
];

const SUNRISE = 6.5;
const SUNSET = 18.5;

export type Sky = {
  top: string;
  horizon: string;
  body: "sun" | "moon";
  // Position of the sun or moon glow, in percent of the viewport.
  x: number;
  y: number;
};

export function skyAt(date: Date): Sky {
  const hour = date.getHours() + date.getMinutes() / 60;
  const after = STOPS.findIndex((stop) => stop.hour > hour);
  const b = STOPS[after]!;
  const a = STOPS[after - 1]!;
  const t = (hour - a.hour) / (b.hour - a.hour);

  const day = hour >= SUNRISE && hour < SUNSET;
  const span = day ? SUNSET - SUNRISE : 24 - (SUNSET - SUNRISE);
  const since = day ? hour - SUNRISE : (hour - SUNSET + 24) % 24;
  const progress = since / span;

  return {
    top: mix(a.top, b.top, t),
    horizon: mix(a.horizon, b.horizon, t),
    body: day ? "sun" : "moon",
    x: 8 + progress * 84,
    y: 70 - Math.sin(progress * Math.PI) * 55,
  };
}

export function mix(from: string, to: string, t: number): string {
  const a = parse(from);
  const b = parse(to);
  return `#${a.map((value, i) => Math.round(value + (b[i]! - value) * t).toString(16).padStart(2, "0")).join("")}`;
}

function parse(hex: string): number[] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}
