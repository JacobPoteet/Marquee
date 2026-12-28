import type { WidgetType } from "../widgets/schemas.ts";

// Opens the settings window at a tab from anywhere on the wall, and at one
// widget's own settings when it is given.

export const TABS = ["widgets", "wallpaper", "daily", "screen", "power", "about"] as const;
export type SettingsTab = (typeof TABS)[number];
export type SettingsAsk = { tab: SettingsTab; widget?: WidgetType };

export const OPEN_SETTINGS = "marquee-open-settings";

export function openSettings(ask: SettingsAsk): void {
  window.dispatchEvent(new CustomEvent<SettingsAsk>(OPEN_SETTINGS, { detail: ask }));
}
