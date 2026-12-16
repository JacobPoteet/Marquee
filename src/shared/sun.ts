// Where the sun is in its day, for dynamic wallpapers and the `auto` theme.
// A "phase" runs from 0 to 1 over one sun day: 0 is midnight, 0.25 sunrise,
// 0.5 noon and 0.75 sunset. Each frame of a dynamic wallpaper sits at a phase,
// so a frame photographed at sunset shows at today's sunset, in December and
// in June alike. Sunrise and sunset follow NOAA's sunrise equation.

const RAD = Math.PI / 180;
const DAY_MS = 86_400_000;

export type Place = { latitude: number; longitude: number };

// Today's sunrise and sunset in ms, for the sun day around `now`. Null in a
// polar day or night, when the sun does not cross the horizon.
export function sunTimes(now: number, place: Place): { rise: number; set: number } | null {
  // Days since J2000, at local solar noon.
  const n = Math.round((now - Date.UTC(2000, 0, 1, 12)) / DAY_MS + place.longitude / 360);
  const noon = n - place.longitude / 360;
  const anomaly = (357.5291 + 0.98560028 * noon) % 360;
  const centre = 1.9148 * Math.sin(anomaly * RAD) + 0.02 * Math.sin(2 * anomaly * RAD) + 0.0003 * Math.sin(3 * anomaly * RAD);
  const ecliptic = (anomaly + centre + 180 + 102.9372) % 360;
  const transit = noon + 0.0053 * Math.sin(anomaly * RAD) - 0.0069 * Math.sin(2 * ecliptic * RAD);
  const declination = Math.asin(Math.sin(ecliptic * RAD) * Math.sin(23.4397 * RAD));
  // The sun's centre 0.833° under the horizon: refraction and its radius.
  const cosHour = (Math.sin(-0.833 * RAD) - Math.sin(place.latitude * RAD) * Math.sin(declination)) / (Math.cos(place.latitude * RAD) * Math.cos(declination));
  if (cosHour < -1 || cosHour > 1) return null;
  const half = Math.acos(cosHour) / (2 * Math.PI);
  const at = (days: number) => Date.UTC(2000, 0, 1, 12) + days * DAY_MS;
  return { rise: at(transit - half), set: at(transit + half) };
}

// The sun's phase now. Daylight stretches between sunrise (0.25) and sunset
// (0.75), night between sunset and the next sunrise. With no sunrise, the
// clock's own fraction of the day stands in.
export function sunPhase(now: number, place: Place): number {
  const today = sunTimes(now, place);
  if (!today) return clockPhase(now);
  const { rise, set } = today;
  if (now >= rise && now < set) return 0.25 + (0.5 * (now - rise)) / (set - rise);
  if (now >= set) {
    const next = sunTimes(now + DAY_MS, place)?.rise ?? rise + DAY_MS;
    return (0.75 + (0.5 * (now - set)) / (next - set)) % 1;
  }
  const last = sunTimes(now - DAY_MS, place)?.set ?? set - DAY_MS;
  return (0.75 + (0.5 * (now - last)) / (rise - last)) % 1;
}

// The sun day that holds `now`, as the clock times of its phases: the
// inverse of sunPhase. `at(0)` is the solar midnight before today's sunrise
// and `at(1)` the one after today's sunset. Null in a polar day or night.
export function sunDay(now: number, place: Place): { rise: number; set: number; at: (phase: number) => number } | null {
  const today = sunTimes(now, place);
  if (!today) return null;
  const { rise, set } = today;
  const lastSet = sunTimes(now - DAY_MS, place)?.set ?? set - DAY_MS;
  const nextRise = sunTimes(now + DAY_MS, place)?.rise ?? rise + DAY_MS;
  const at = (phase: number) => {
    if (phase < 0.25) return lastSet + ((phase + 0.25) / 0.5) * (rise - lastSet);
    if (phase < 0.75) return rise + ((phase - 0.25) / 0.5) * (set - rise);
    return set + ((phase - 0.75) / 0.5) * (nextRise - set);
  };
  return { rise, set, at };
}

export function clockPhase(now: number): number {
  const date = new Date(now);
  return (date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds()) / 86_400;
}

// Whether the sun is down: the `auto` theme's dark.
export const isNight = (phase: number): boolean => phase < 0.25 || phase >= 0.75;

// The frame for a phase: the last one at or before it, around the clock, the
// way a Mac holds each frame until the next one's time.
export function frameAt(phases: readonly number[], phase: number): number {
  if (phases.length === 0) return -1;
  let best = -1;
  let bestGap = Infinity;
  phases.forEach((at, i) => {
    const gap = (((phase - at) % 1) + 1) % 1;
    if (gap < bestGap) {
      best = i;
      bestGap = gap;
    }
  });
  return best;
}

// A Mac solar wallpaper places a frame by the sun's altitude and azimuth.
// Read on an equinox at 40° north, that is a phase: morning while the sun is
// in the east (azimuth under 180°), evening in the west.
export function phaseOfAltitude(altitude: number, azimuth: number): number {
  const cosLat = Math.cos(40 * RAD);
  const hourAngle = Math.acos(Math.max(-1, Math.min(1, Math.sin(altitude * RAD) / cosLat))) / (2 * Math.PI);
  const morning = azimuth < 180;
  return (((morning ? 0.5 - hourAngle : 0.5 + hourAngle) % 1) + 1) % 1;
}
