import { useEffect, useState, type KeyboardEvent, type ReactNode } from "react";
import { TEXT_SCALES, type DesktopSettings, type DesktopState, type Monitor, type SettingsBridge } from "../shared/desktop.ts";
import { clockPhase, isNight, sunPhase, type Place } from "../shared/sun.ts";
import { Sheet } from "../widgets/EditSheet.tsx";
import { pretend } from "./pretend.ts";
import { BuildInfo } from "./BuildInfo.tsx";
import { Choice } from "./Choice.tsx";
import { DailySettings } from "./daily/DailySettings.tsx";
import { OPEN_SETTINGS, TABS, type SettingsAsk, type SettingsTab } from "./openSettings.ts";
import type { DashboardConfig } from "../shared/schema.ts";
import type { EditApi } from "./useEdit.ts";
import { SetupPanel, wantsLook, type SetupState } from "./Setup.tsx";
import { WidgetsPanel, type WidgetsProps } from "./WidgetMenu.tsx";

// The settings window: one tab for each part of Marquee. Widgets, Wallpaper,
// Daily page and Setup change your files, so they need the edit code. Screen and
// Power are the Windows app's own: which monitor the wall is on, the pointer,
// text size, night dimming and the screen's hours. Only the app's own window
// has those, through its preload; they belong to this PC, so they live in the
// app's settings.json. That window sits on the PC's own desk, beside the tray
// that holds the same switches, so they ask for no code.

const bridge = (): SettingsBridge | undefined => (typeof window === "undefined" ? undefined : window.marquee?.settings);

// The app's settings as they stand, kept current, and whether the tray asked
// for the sheet. Null in a browser, or until the app answers.
export function useDesktop(): { state: DesktopState | null; asked: number } {
  const [state, setState] = useState<DesktopState | null>(null);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    const settings = bridge();
    if (!settings) return;
    let live = true;
    void settings.state().then((first) => live && first && setState(first));
    const stopChange = settings.onChange(setState);
    const stopOpen = settings.onOpen(() => setAsked((count) => count + 1));
    return () => {
      live = false;
      stopChange();
      stopOpen();
    };
  }, []);
  return { state, asked };
}

// What the settings do to the wall itself: the text size and the hidden
// pointer through the root element, and how dark the night veil is now.
export function useDesktopEffects(settings: DesktopSettings | null, place: Place | null): number {
  const root = typeof document === "undefined" ? null : document.documentElement;
  const scale = settings?.textScale ?? 1;
  const hide = settings?.hideCursor ?? false;
  useEffect(() => {
    if (!root) return;
    if (scale === 1) root.style.removeProperty("--text-scale");
    else root.style.setProperty("--text-scale", String(scale));
    if (hide) root.dataset.hideCursor = "";
    else delete root.dataset.hideCursor;
  }, [root, scale, hide]);

  const [now, setNow] = useState(() => Date.now());
  const dim = settings?.dimAtNight ?? false;
  useEffect(() => {
    if (!dim) return;
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, [dim]);
  if (!settings || !dim) return 0;
  return nightNow(pretend(now), place) ? settings.dimStrength : 0;
}

// Sunset to sunrise where the dashboard knows its place; with none, 6 pm to 6 am.
export function nightNow(now: number, place: Place | null): boolean {
  return isNight(place ? sunPhase(now, place) : clockPhase(now));
}

type Props = {
  // The Windows app's own settings; null in a browser, which has none.
  desktop: { state: DesktopState | null; asked: number };
  config: DashboardConfig | null;
  edit: EditApi;
  onBook: () => void;
  // Null while the daily page is up and there is no wall to arrange.
  widgets: WidgetsProps | null;
  wallpaper: ReactNode;
  setup: SetupState;
};

const NAMES: Record<SettingsTab, string> = { widgets: "Widgets", wallpaper: "Wallpaper", daily: "Daily page", setup: "Setup", screen: "Screen", power: "Power", about: "About" };

// The tabs with something in them here. A browser has no monitor or power
// settings, and a wall nobody may edit has no widgets to change.
export function tabsFor({ desktop, editable, wall }: { desktop: boolean; editable: boolean; wall: boolean }): SettingsTab[] {
  const has: Record<SettingsTab, boolean> = { widgets: editable && wall, wallpaper: true, daily: editable || desktop, setup: editable || desktop, screen: desktop, power: desktop, about: true };
  return TABS.filter((tab) => has[tab]);
}

export function SettingsButton(props: Props) {
  const { desktop, config, edit } = props;
  const [open, setOpen] = useState(false);
  // It opens where it was left.
  const [tab, setTab] = useState<SettingsTab>("widgets");
  const [widget, setWidget] = useState<number | null>(null);
  const [adding, setAdding] = useState<string | true | null>(null);

  // The tray's Settings item is about this PC, so it opens at its screen.
  const [seen, setSeen] = useState(0);
  if (desktop.asked > seen) {
    setSeen(desktop.asked);
    setTab("screen");
    setOpen(true);
  }

  const page = config?.pages[0]?.widgets;
  useEffect(() => {
    const show = (event: Event) => {
      const ask = (event as CustomEvent<SettingsAsk>).detail;
      setTab(ask.tab);
      if (typeof ask.widget === "number") setWidget(ask.widget);
      else if (ask.widget) setWidget(Math.max(0, page?.findIndex(({ type }) => type === ask.widget) ?? 0));
      setAdding(ask.add ?? null);
      setOpen(true);
    };
    window.addEventListener(OPEN_SETTINGS, show);
    return () => window.removeEventListener(OPEN_SETTINGS, show);
  }, [page]);

  const tabs = tabsFor({ desktop: desktop.state !== null, editable: edit.enabled, wall: props.widgets !== null });
  const close = () => {
    setOpen(false);
    setWidget(null);
    setAdding(null);
  };
  const look = wantsLook(props.setup.info);
  return (
    <>
      <button type="button" className={`backdrop-next near${look ? " wants-look" : ""}`} onClick={() => (look && setTab("setup"), setOpen(true))} aria-label={look ? "Settings: something in Setup to look at" : "Settings"} title="Settings">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path d="M12 2.75v2.5M12 18.75v2.5M2.75 12h2.5M18.75 12h2.5M5.46 5.46l1.77 1.77M16.77 16.77l1.77 1.77M5.46 18.54l1.77-1.77M16.77 7.23l1.77-1.77" />
        </svg>
      </button>
      {open && <SettingsSheet {...props} tabs={tabs} tab={tabs.includes(tab) ? tab : tabs[0]!} onTab={setTab} widget={widget} onWidget={setWidget} adding={adding} onAdding={setAdding} onClose={close} />}
    </>
  );
}

type SheetProps = Props & { tabs: SettingsTab[]; tab: SettingsTab; onTab: (tab: SettingsTab) => void; widget: number | null; onWidget: (widget: number | null) => void; adding: string | true | null; onAdding: (adding: string | true | null) => void; onClose: () => void };

function SettingsSheet({ desktop, config, edit, onBook, widgets, wallpaper, setup, tabs, tab, onTab, widget, onWidget, adding, onAdding, onClose }: SheetProps) {
  // A tab stays as it was left while the window is open, so a half-filled
  // form survives a look at another tab.
  const [visited, setVisited] = useState<ReadonlySet<SettingsTab>>(new Set([tab]));
  if (!visited.has(tab)) setVisited(new Set([...visited, tab]));

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    const at = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : step ? (tabs.indexOf(tab) + step + tabs.length) % tabs.length : -1;
    if (at < 0) return;
    event.preventDefault();
    onTab(tabs[at]!);
    event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=tab]")[at]?.focus();
  };

  const { state } = desktop;
  const panels: Record<SettingsTab, ReactNode> = {
    widgets: widgets && <WidgetsPanel {...widgets} settings={widget} onSettings={onWidget} adding={adding} onAdding={onAdding} />,
    wallpaper,
    daily: config && <DailySettings config={config} edit={edit} onBook={onBook} onWall={widgets !== null} />,
    setup: <SetupPanel setup={setup} edit={edit} onOpen={state ? (what) => void bridge()?.open(what) : null} />,
    screen: state && <ScreenPanel state={state} />,
    power: state && <PowerPanel state={state} />,
    about: <AboutPanel desktop={state !== null} />,
  };

  return (
    <Sheet label="Settings" onClose={onClose}>
      <div className="st-body">
        <div className="st-tabs" role="tablist" aria-label="Settings" aria-orientation="vertical" onKeyDown={onKey}>
          {tabs.map((each) => (
            <button key={each} type="button" role="tab" id={`st-tab-${each}`} aria-selected={each === tab} aria-controls={`st-panel-${each}`} tabIndex={each === tab ? 0 : -1} className="st-tab" onClick={() => onTab(each)}>
              {NAMES[each]}
            </button>
          ))}
        </div>
        {tabs
          .filter((each) => visited.has(each))
          .map((each) => (
            <div key={each} className="st-panel" role="tabpanel" id={`st-panel-${each}`} aria-labelledby={`st-tab-${each}`} hidden={each !== tab}>
              {panels[each]}
            </div>
          ))}
        <div className="sheet-actions st-done">
          <button type="button" className="pill pill-dark" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </Sheet>
  );
}

const SIZES: { scale: (typeof TEXT_SCALES)[number]; label: string }[] = [
  { scale: 0.9, label: "Smaller" },
  { scale: 1, label: "Default" },
  { scale: 1.15, label: "Larger" },
  { scale: 1.3, label: "Largest" },
];

const STRENGTHS = [
  { strength: 0.25, label: "Light" },
  { strength: 0.4, label: "Medium" },
  { strength: 0.6, label: "Strong" },
];

const DAY_HOURS = { from: "07:00", to: "23:00" };

const change = (next: Partial<DesktopSettings>) => void bridge()?.set(next);

function ScreenPanel({ state }: { state: DesktopState }) {
  const { settings: current, monitors } = state;
  const strength = STRENGTHS.reduce((best, each) => (Math.abs(each.strength - current.dimStrength) < Math.abs(best.strength - current.dimStrength) ? each : best));
  return (
    <>
      <h2 className="sheet-title">Screen</h2>
      <section className="st-section" aria-labelledby="st-screen">
        <h3 className="st-head" id="st-screen">
          Monitor
        </h3>
        <MonitorMap monitors={monitors} onPick={(id) => void bridge()?.show(id)} />
        <div className="st-row">
          <p className="sheet-text">{monitors.length > 1 ? "Click a monitor to move the wall there. Marquee keeps to it, and comes back when it is plugged in again." : "One monitor is plugged in. Plug in another to choose."}</p>
          {monitors.length > 1 && (
            <button type="button" className="pill st-small" onClick={() => void bridge()?.identify()}>
              Identify
            </button>
          )}
        </div>
        <label className="check">
          <input type="checkbox" checked={current.fullscreen} onChange={(event) => change({ fullscreen: event.target.checked })} />
          Fill the monitor (F11)
        </label>
      </section>

      <section className="st-section" aria-labelledby="st-look">
        <h3 className="st-head" id="st-look">
          Display
        </h3>
        <div className="st-row">
          <span className="st-label">Text size</span>
          <Choice options={SIZES.map(({ scale, label }) => ({ key: scale, label }))} value={current.textScale} label="Text size" onPick={(textScale) => change({ textScale })} />
        </div>
        <label className="check">
          <input type="checkbox" checked={current.hideCursor} onChange={(event) => change({ hideCursor: event.target.checked })} />
          Hide the pointer when it stops moving
        </label>
        <label className="check">
          <input type="checkbox" checked={current.dimAtNight} onChange={(event) => change({ dimAtNight: event.target.checked })} />
          Dim the wall at night
        </label>
        {current.dimAtNight && (
          <div className="st-row st-indent">
            <span className="sheet-text">From sunset to sunrise where the dashboard knows its place, or 6 pm to 6 am.</span>
            <Choice options={STRENGTHS.map(({ strength: key, label }) => ({ key, label }))} value={strength.strength} label="How dim" onPick={(dimStrength) => change({ dimStrength })} />
          </div>
        )}
      </section>
    </>
  );
}

function PowerPanel({ state }: { state: DesktopState }) {
  const { settings: current, packaged } = state;
  const awake = !current.keepAwake ? "off" : current.awakeHours ? "hours" : "always";
  return (
    <>
      <h2 className="sheet-title">Power</h2>
      <div className="st-row">
        <span className="st-label">Keep the screen on</span>
        <Choice
          options={[
            { key: "off", label: "Off" },
            { key: "always", label: "Always" },
            { key: "hours", label: "During hours" },
          ]}
          value={awake}
          label="Keep the screen on"
          onPick={(mode) => change(mode === "off" ? { keepAwake: false } : { keepAwake: true, awakeHours: mode === "hours" ? (current.awakeHours ?? DAY_HOURS) : null })}
        />
      </div>
      {awake === "hours" && current.awakeHours && (
        <div className="st-row st-indent">
          <span className="st-hours">
            <input
              className="field field-small st-time"
              type="time"
              aria-label="Screen on from"
              value={current.awakeHours.from}
              onChange={(event) => event.target.value && change({ awakeHours: { from: event.target.value, to: current.awakeHours!.to } })}
            />
            <span>to</span>
            <input
              className="field field-small st-time"
              type="time"
              aria-label="Screen on until"
              value={current.awakeHours.to}
              onChange={(event) => event.target.value && change({ awakeHours: { from: current.awakeHours!.from, to: event.target.value } })}
            />
          </span>
        </div>
      )}
      <p className="sheet-text">{awake === "off" ? "Windows turns the screen off on its own sleep timer." : awake === "always" ? "Marquee holds the screen on, day and night." : "Marquee holds the screen on in these hours. Outside them, Windows turns it off on its own sleep timer."}</p>
      <label className="check">
        <input type="checkbox" checked={current.startAtLogin} disabled={!packaged} onChange={(event) => change({ startAtLogin: event.target.checked })} />
        Start with Windows{packaged ? "" : " (in the installed app)"}
      </label>
    </>
  );
}

function AboutPanel({ desktop }: { desktop: boolean }) {
  return (
    <>
      <h2 className="sheet-title">About</h2>
      <BuildInfo />
      <p className="sheet-text">{desktop ? "Screen and Power belong to this PC. Everything else is" : "These settings are"} kept in dashboard.yaml, and keys in .env.</p>
    </>
  );
}

// The monitors as Windows arranges them, to scale, each a button.
function MonitorMap({ monitors, onPick }: { monitors: Monitor[]; onPick: (id: number) => void }) {
  if (monitors.length === 0) return null;
  const box = mapBox(monitors);
  return (
    // To scale, and no taller than 11rem: a tall arrangement narrows instead.
    <div className="st-map" style={{ aspectRatio: `${box.width} / ${box.height}`, width: `min(100%, calc(11rem * ${box.width / box.height}))` }}>
      {monitors.map((monitor) => (
        <button
          key={monitor.id}
          type="button"
          className={`st-monitor${monitor.current ? " is-on" : ""}`}
          style={{
            left: `${((monitor.bounds.x - box.x) / box.width) * 100}%`,
            top: `${((monitor.bounds.y - box.y) / box.height) * 100}%`,
            width: `${(monitor.bounds.width / box.width) * 100}%`,
            height: `${(monitor.bounds.height / box.height) * 100}%`,
          }}
          aria-pressed={monitor.current}
          aria-label={`Monitor ${monitor.number}, ${monitor.label}${monitor.primary ? ", main" : ""}${monitor.current ? ", the wall is here" : ""}`}
          onClick={() => !monitor.current && onPick(monitor.id)}
        >
          <span className="st-monitor-number">{monitor.number}</span>
          <span className="st-monitor-name">{monitor.label}</span>
          <span className="st-monitor-note">{monitor.current ? "Wall is here" : monitor.primary ? "Main" : `${monitor.bounds.width} × ${monitor.bounds.height}`}</span>
        </button>
      ))}
    </div>
  );
}

// The rectangle around every monitor, in Windows' desktop pixels.
export function mapBox(monitors: readonly Monitor[]): { x: number; y: number; width: number; height: number } {
  const x = Math.min(...monitors.map((each) => each.bounds.x));
  const y = Math.min(...monitors.map((each) => each.bounds.y));
  const right = Math.max(...monitors.map((each) => each.bounds.x + each.bounds.width));
  const bottom = Math.max(...monitors.map((each) => each.bounds.y + each.bounds.height));
  return { x, y, width: right - x, height: bottom - y };
}
