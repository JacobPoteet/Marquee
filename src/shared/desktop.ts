// The Windows app's own settings, as its settings sheet shows them. They
// belong to this PC and this window, so they live in the app's settings.json,
// never in dashboard.yaml. The preload hands them to the app's own window;
// a browser on another screen has none.

// "07:00" to "23:00". With `from` after `to` the hours run overnight.
export type Hours = { from: string; to: string };

export type DesktopSettings = {
  fullscreen: boolean;
  // Hold the monitor awake, during `awakeHours` when they are set. Off, and
  // outside the hours, Windows' own sleep timer applies.
  keepAwake: boolean;
  awakeHours: Hours | null;
  startAtLogin: boolean;
  // Hide the pointer while nobody is moving it.
  hideCursor: boolean;
  // Multiplies the wall's root font: the text and spacing sized in rem.
  textScale: number;
  // Darken the wall from sunset to sunrise, by `dimStrength` (0 to 1).
  dimAtNight: boolean;
  dimStrength: number;
};

export const TEXT_SCALES = [0.9, 1, 1.15, 1.3] as const;

// A monitor as the settings sheet draws it. `number` is its place in
// Windows' list, the same number Identify flashes on it.
export type Monitor = {
  id: number;
  number: number;
  label: string;
  primary: boolean;
  current: boolean;
  bounds: { x: number; y: number; width: number; height: number };
};

export type DesktopState = { settings: DesktopSettings; monitors: Monitor[]; version: string; packaged: boolean };

export type Openable = "config" | "dashboard" | "log";

export type SettingsBridge = {
  state: () => Promise<DesktopState | null>;
  set: (change: Partial<DesktopSettings>) => Promise<void>;
  // Move the wall to this monitor, and keep it there.
  show: (monitor: number) => Promise<void>;
  // Flash each monitor's number on it for a few seconds.
  identify: () => Promise<void>;
  open: (what: Openable) => Promise<void>;
  onChange: (listener: (state: DesktopState) => void) => () => void;
  // The tray's Settings item asks the page to open the sheet.
  onOpen: (listener: () => void) => () => void;
};
