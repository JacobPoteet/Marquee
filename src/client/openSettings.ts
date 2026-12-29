import type { WidgetType } from "../widgets/schemas.ts";

// Opens the settings window at a tab from anywhere on the wall, and at one
// widget's own settings when it is given, by its type or its place on the page.
// `add` opens the list of widgets to add, or the form for one type.

export const TABS = ["widgets", "wallpaper", "daily", "setup", "screen", "power", "about"] as const;
export type SettingsTab = (typeof TABS)[number];
export type SettingsAsk = { tab: SettingsTab; widget?: WidgetType | number; add?: string | true };

export const OPEN_SETTINGS = "marquee-open-settings";

export function openSettings(ask: SettingsAsk): void {
  window.dispatchEvent(new CustomEvent<SettingsAsk>(OPEN_SETTINGS, { detail: ask }));
}
