// Which monitor the wall opens on. Kept apart from Electron so it can be tested.

import type { Monitor } from "../shared/desktop.ts";

export type Display = { id: number; label: string; primary: boolean };
export type SavedDisplay = { id: number; label: string };

// The monitor you chose when it is plugged in, found by id, then by name
// (Windows can renumber monitors after a driver update). With no choice yet,
// the first monitor that is not the main one: Marquee is meant for the spare
// screen. With one monitor, that one.
export function pickDisplay<T extends Display>(displays: T[], saved: SavedDisplay | undefined): T | undefined {
  if (saved) {
    const match = displays.find((display) => display.id === saved.id) ?? (saved.label ? displays.find((display) => display.label === saved.label) : undefined);
    if (match) return match;
  }
  return displays.find((display) => !display.primary) ?? displays[0];
}

// The monitors as the settings sheet and the tray list them, numbered in
// Windows' order, the numbers Identify flashes. A monitor with no name from
// its driver goes by its number.
export function monitorsOf(displays: (Display & { bounds: Monitor["bounds"] })[], current: number | undefined): Monitor[] {
  return displays.map((display, index) => ({
    id: display.id,
    number: index + 1,
    label: display.label || `Monitor ${index + 1}`,
    primary: display.primary,
    current: display.id === current,
    bounds: { x: display.bounds.x, y: display.bounds.y, width: display.bounds.width, height: display.bounds.height },
  }));
}

// Where a link on the wall goes. Bookmarks, homelab chips and headlines point
// at other sites: they open in your default browser, and the window stays on
// the wall. Only the wall's own pages load in the window; any other scheme
// (javascript:, file:) goes nowhere.
export type LinkTarget = "wall" | "browser" | "nowhere";

const OUTSIDE = new Set(["http:", "https:", "mailto:"]);

export function linkTarget(url: string, wall: string): LinkTarget {
  try {
    const target = new URL(url);
    if (target.origin === new URL(wall).origin) return "wall";
    return OUTSIDE.has(target.protocol) ? "browser" : "nowhere";
  } catch {
    return "nowhere";
  }
}
