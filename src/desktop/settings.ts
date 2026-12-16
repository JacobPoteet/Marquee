import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { SavedDisplay } from "./display.ts";

// The desktop app's own choices, from the tray. The dashboard itself lives in
// config/dashboard.yaml; these are about the window and the machine.
export type Settings = {
  display?: SavedDisplay;
  fullscreen: boolean;
  // Hold the monitor awake. Off by default, so Windows' own sleep timer applies.
  keepAwake: boolean;
  startAtLogin: boolean;
  // The version that last ran, to say "updated" once after an update.
  lastVersion?: string;
};

const defaults: Settings = { fullscreen: true, keepAwake: false, startAtLogin: true };

export function loadSettings(file: string): Settings {
  try {
    return { ...defaults, ...(JSON.parse(readFileSync(file, "utf8")) as Partial<Settings>) };
  } catch {
    return { ...defaults };
  }
}

export function saveSettings(file: string, settings: Settings): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`, "utf8");
}
