import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { TEXT_SCALES, type DesktopSettings, type Hours } from "../shared/desktop.ts";
import type { SavedDisplay } from "./display.ts";

// The desktop app's own choices, from the settings sheet and the tray. The
// dashboard itself lives in config/dashboard.yaml; these are about the window
// and the machine.
export type Settings = DesktopSettings & {
  display?: SavedDisplay;
  // The version that last ran, to say "updated" once after an update.
  lastVersion?: string;
  // When the app closed itself to install an update, in ms. The run that
  // follows is a restart, not someone opening Marquee.
  restarting?: number;
};

const defaults: Settings = {
  fullscreen: true,
  keepAwake: false,
  awakeHours: null,
  startAtLogin: true,
  hideCursor: true,
  textScale: 1,
  dimAtNight: false,
  dimStrength: 0.4,
};

// The settings the sheet may see: everything but where the app keeps notes.
export function shown({ display: _display, lastVersion: _lastVersion, restarting: _restarting, ...rest }: Settings): DesktopSettings {
  return rest;
}

export function loadSettings(file: string): Settings {
  try {
    const saved = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    const settings: Settings = { ...defaults, ...clean(saved) };
    if (isSaved(saved.display)) settings.display = { id: saved.display.id, label: saved.display.label };
    if (typeof saved.lastVersion === "string") settings.lastVersion = saved.lastVersion;
    if (typeof saved.restarting === "number") settings.restarting = saved.restarting;
    return settings;
  } catch {
    return { ...defaults };
  }
}

export function saveSettings(file: string, settings: Settings): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`, "utf8");
}

// An installer that took longer than this failed, and someone started the app.
const RESTART_MS = 10 * 60_000;

// Whether this run is the app coming back from its own update.
export function cameBack(settings: Pick<Settings, "restarting">, now: number): boolean {
  return settings.restarting !== undefined && now >= settings.restarting && now - settings.restarting < RESTART_MS;
}

const FLAGS = ["fullscreen", "keepAwake", "startAtLogin", "hideCursor", "dimAtNight"] as const;

// The fields of a change from the page that are known and well formed. The
// page is the app's own, but what it sends is still checked: a bad value in
// settings.json would follow the app into every start.
export function clean(input: unknown): Partial<DesktopSettings> {
  if (!input || typeof input !== "object") return {};
  const change = input as Record<string, unknown>;
  const out: Partial<DesktopSettings> = {};
  for (const flag of FLAGS) if (typeof change[flag] === "boolean") out[flag] = change[flag];
  if (typeof change.textScale === "number" && (TEXT_SCALES as readonly number[]).includes(change.textScale)) out.textScale = change.textScale;
  if (typeof change.dimStrength === "number" && Number.isFinite(change.dimStrength)) out.dimStrength = Math.min(0.8, Math.max(0.1, change.dimStrength));
  if (change.awakeHours === null) out.awakeHours = null;
  else if (isHours(change.awakeHours)) out.awakeHours = { from: change.awakeHours.from, to: change.awakeHours.to };
  return out;
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function isHours(value: unknown): value is Hours {
  const hours = value as Hours | null;
  return typeof hours === "object" && hours !== null && typeof hours.from === "string" && typeof hours.to === "string" && TIME.test(hours.from) && TIME.test(hours.to);
}

function isSaved(value: unknown): value is SavedDisplay {
  const saved = value as SavedDisplay | null;
  return typeof saved === "object" && saved !== null && typeof saved.id === "number" && typeof saved.label === "string";
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

// Whether `at` falls inside the hours, by the PC's clock. Hours from 23:00
// to 07:00 run overnight; the same time at both ends means all day.
export function withinHours(hours: Hours, at: Date): boolean {
  const from = minutes(hours.from);
  const to = minutes(hours.to);
  const now = at.getHours() * 60 + at.getMinutes();
  if (from === to) return true;
  return from < to ? now >= from && now < to : now >= from || now < to;
}

// Whether the app holds the monitor awake right now.
export function holdsAwake(settings: DesktopSettings, at: Date): boolean {
  return settings.keepAwake && (settings.awakeHours === null || withinHours(settings.awakeHours, at));
}
