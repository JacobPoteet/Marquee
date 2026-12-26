// Where the Windows app's updater stands, as its tray and the widget menu
// show it. The desktop app sends it to its own window through the preload
// (src/desktop/preload.ts); a browser on another screen has no updater.

import type { SettingsBridge } from "./desktop.ts";

export type UpdateState =
  | { kind: "off"; reason: string }
  | { kind: "idle" }
  | { kind: "checking" }
  // When the last check found nothing, as an ISO time.
  | { kind: "current"; at: string }
  | { kind: "downloading"; version: string; percent: number }
  // Downloaded, waiting for the PC to idle or lock.
  | { kind: "ready"; version: string }
  | { kind: "installing"; version: string }
  | { kind: "error"; message: string };

// What the preload puts on `window.marquee` in the app's own window.
export type DesktopBridge = {
  updates: {
    state: () => Promise<UpdateState>;
    // Check now, and install and restart as soon as an update is down.
    now: () => Promise<void>;
    // Calls back on every change; returns the function that stops it.
    onChange: (listener: (state: UpdateState) => void) => () => void;
  };
  settings: SettingsBridge;
  daily: {
    // Whether someone opened Marquee, asked by the first page of a run. False
    // after a restart for an update, and to every page after the first.
    opened: () => Promise<boolean>;
    // Someone is reading or writing: no update for the next few minutes.
    hold: () => Promise<void>;
  };
};

declare global {
  interface Window {
    marquee?: DesktopBridge;
  }
}
