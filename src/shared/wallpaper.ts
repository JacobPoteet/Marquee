import { z } from "zod";
import type { DashboardConfig, Wallpaper } from "./schema.ts";
import { frameAt, isNight, sunDay, sunPhase, type Place } from "./sun.ts";

const DAY_MS = 86_400_000;

// A dynamic wallpaper as the screen sees it: its frames, each at a phase of
// the sun's day (sun.ts), and which frame is its light one and its dark one.

export type Frame = { src: string; thumb?: string; phase: number };
export type Dynamic = { frames: Frame[]; light: number; dark: number | null };

// The wallpaper.json `npm run wallpaper` writes beside the frames it took
// out of a .heic. `file` is a name in the same folder.
export const manifestSchema = z.object({
  frames: z.array(z.object({ file: z.string().min(1), thumb: z.string().min(1).optional(), phase: z.number().min(0).max(1) })).min(1),
  light: z.number().int().min(0),
  dark: z.number().int().min(0).nullable(),
  // Where it came from, for the sheet.
  source: z.string().optional(),
});

export type Manifest = z.infer<typeof manifestSchema>;

// Two links make a dynamic wallpaper of two frames: light from sunrise, dark
// from sunset.
export function linkFrames(wallpaper: Wallpaper): Dynamic | null {
  if (!wallpaper.light) return null;
  if (!wallpaper.dark) return { frames: [{ src: wallpaper.light, phase: 0.25 }], light: 0, dark: null };
  return {
    frames: [
      { src: wallpaper.light, phase: 0.25 },
      { src: wallpaper.dark, phase: 0.75 },
    ],
    light: 0,
    dark: 1,
  };
}

// What to show now: the frame and whether it is a light frame standing in
// for a missing dark one, which the screen dims. A fixed theme pins the
// light or dark frame; `auto` with the sun known walks every frame.
export function chooseFrame(dynamic: Dynamic, dark: boolean, phase: number | null): { frame: Frame; dimmed: boolean } | null {
  if (phase !== null) {
    const at = frameAt(
      dynamic.frames.map((frame) => frame.phase),
      phase,
    );
    const frame = dynamic.frames[at];
    // A one-frame wallpaper has nothing for the night but its light frame.
    if (frame) return { frame, dimmed: dynamic.frames.length === 1 && isNight(phase) };
  }
  const index = dark ? (dynamic.dark ?? dynamic.light) : dynamic.light;
  const frame = dynamic.frames[index];
  return frame ? { frame, dimmed: dark && dynamic.dark === null } : null;
}

// Where the wall is: `location`, or the first clock or weather tile's place.
export function placeOf(config: DashboardConfig): Place | null {
  if (config.location) return config.location;
  for (const page of config.pages) {
    for (const widget of page.widgets) {
      if (widget.type === "weather") return { latitude: widget.latitude, longitude: widget.longitude };
      if (widget.type === "clock" && widget.weather) return { latitude: widget.weather.latitude, longitude: widget.weather.longitude };
    }
  }
  return null;
}

// The sun's phase for the `auto` theme, or null when it does not follow the
// sun: a fixed theme, or no place to find the sun by.
export function followedPhase(theme: DashboardConfig["theme"], place: Place | null, now: number): number | null {
  return theme === "auto" && place ? sunPhase(now, place) : null;
}

// A dynamic wallpaper's day, for the schedule in the wallpaper sheet: when
// each frame comes up today and how long it stays, and how often the
// wallpaper changes by day and by night. Without a place, or in a polar day
// or night, the clock's own day stands in and there is no sunrise.
export type Slot = { frame: Frame; start: number; end: number; day: boolean };
export type Stretch = { frames: number; shortest: number; longest: number };
export type Schedule = { rise: number | null; set: number | null; slots: Slot[]; day: Stretch | null; night: Stretch | null };

export function scheduleOf(dynamic: Dynamic, place: Place | null, now: number): Schedule {
  const sun = place ? sunDay(now, place) : null;
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const at = sun?.at ?? ((phase: number) => midnight + phase * DAY_MS);
  const length = at(1) - at(0);
  // Frames that share a phase show as one: frameAt keeps the first.
  const sorted = [...dynamic.frames].sort((a, b) => a.phase - b.phase).filter((frame, i, all) => i === 0 || frame.phase !== all[i - 1]!.phase);
  const slots = sorted.map((frame, i) => {
    const next = sorted[i + 1];
    const start = at(frame.phase);
    return { frame, start, end: next ? at(next.phase) : at(sorted[0]!.phase) + length, day: sun !== null && !isNight(frame.phase) };
  });
  const stretch = (day: boolean): Stretch | null => {
    const held = slots.filter((slot) => slot.day === day).map((slot) => slot.end - slot.start);
    return held.length === 0 ? null : { frames: held.length, shortest: Math.min(...held), longest: Math.max(...held) };
  };
  return { rise: sun?.rise ?? null, set: sun?.set ?? null, slots, day: sun ? stretch(true) : null, night: stretch(false) };
}

// The slot on screen at `now` and the time the next one takes over, with
// the schedule repeated a day either side so a time past solar midnight
// still finds its frame.
export function slotAt(schedule: Schedule, now: number): { slot: Slot; until: number } | null {
  const { slots } = schedule;
  if (slots.length === 0) return null;
  const length = slots[slots.length - 1]!.end - slots[0]!.start;
  for (const shift of [0, -length, length]) {
    const slot = slots.find((one) => now >= one.start + shift && now < one.end + shift);
    if (slot) return { slot, until: slot.end + shift };
  }
  return null;
}
