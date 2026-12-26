import { useEffect, useState } from "react";
import { TEXT_SCALES, type DesktopSettings, type DesktopState, type Monitor, type SettingsBridge } from "../shared/desktop.ts";
import { clockPhase, isNight, sunPhase, type Place } from "../shared/sun.ts";
import { Sheet } from "../widgets/EditSheet.tsx";
import { pretend } from "./pretend.ts";
import { BuildInfo } from "./BuildInfo.tsx";
import { Choice } from "./Choice.tsx";
import { DailySettings } from "./daily/DailySettings.tsx";
import type { DashboardConfig } from "../shared/schema.ts";
import type { EditApi } from "./useEdit.ts";

// The Windows app's settings: which monitor the wall is on, the window, the
// pointer, text size, night dimming, the screen's hours, and where its files
// are. Only the app's own window has them, through its preload; they belong to
// this PC, so they live in the app's settings.json and never in dashboard.yaml.
// The daily page's section is the exception (daily/DailySettings.tsx).
// The window sits on the PC's own desk, beside the tray that holds the same
// switches, so the sheet asks for no edit code.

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

// What the sheet needs for the settings that live in dashboard.yaml.
type Wall = { config: DashboardConfig | null; edit: EditApi; onBook: () => void };

export function SettingsButton({ state, asked, ...wall }: { state: DesktopState | null; asked: number } & Wall) {
  const [pressed, setPressed] = useState(false);
  // Each ask from the tray opens the sheet once: closing it marks the asks seen.
  const [seen, setSeen] = useState(0);
  const open = pressed || asked > seen;
  if (!state) return null;
  return (
    <>
      <button type="button" className="backdrop-next settings-button near" onClick={() => setPressed(true)} aria-label="Settings" title="Settings">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path d="M12 2.75v2.5M12 18.75v2.5M2.75 12h2.5M18.75 12h2.5M5.46 5.46l1.77 1.77M16.77 16.77l1.77 1.77M5.46 18.54l1.77-1.77M16.77 7.23l1.77-1.77" />
        </svg>
      </button>
      {open && (
        <SettingsSheet
          state={state}
          {...wall}
          onClose={() => {
            setPressed(false);
            setSeen(asked);
          }}
        />
      )}
    </>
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

function SettingsSheet({ state, config, edit, onBook, onClose }: { state: DesktopState; onClose: () => void } & Wall) {
  const settings = bridge();
  if (!settings) return null;
  const { settings: current, monitors, packaged } = state;
  const set = (change: Partial<DesktopSettings>) => void settings.set(change);
  const awake = !current.keepAwake ? "off" : current.awakeHours ? "hours" : "always";
  const strength = STRENGTHS.reduce((best, each) => (Math.abs(each.strength - current.dimStrength) < Math.abs(best.strength - current.dimStrength) ? each : best));

  return (
    <Sheet label="Settings" onClose={onClose}>
      <div className="sheet-body st-body">
        <h2 className="sheet-title">Settings</h2>

        <section className="st-section" aria-labelledby="st-screen">
          <h3 className="st-head" id="st-screen">
            Monitor
          </h3>
          <MonitorMap monitors={monitors} onPick={(id) => void settings.show(id)} />
          <div className="st-row">
            <p className="sheet-text">{monitors.length > 1 ? "Click a monitor to move the wall there. Marquee keeps to it, and comes back when it is plugged in again." : "One monitor is plugged in. Plug in another to choose."}</p>
            {monitors.length > 1 && (
              <button type="button" className="pill st-small" onClick={() => void settings.identify()}>
                Identify
              </button>
            )}
          </div>
          <label className="check">
            <input type="checkbox" checked={current.fullscreen} onChange={(event) => set({ fullscreen: event.target.checked })} />
            Fill the monitor (F11)
          </label>
        </section>

        <section className="st-section" aria-labelledby="st-look">
          <h3 className="st-head" id="st-look">
            Display
          </h3>
          <div className="st-row">
            <span className="st-label">Text size</span>
            <Choice options={SIZES.map(({ scale, label }) => ({ key: scale, label }))} value={current.textScale} label="Text size" onPick={(textScale) => set({ textScale })} />
          </div>
          <label className="check">
            <input type="checkbox" checked={current.hideCursor} onChange={(event) => set({ hideCursor: event.target.checked })} />
            Hide the pointer when it stops moving
          </label>
          <label className="check">
            <input type="checkbox" checked={current.dimAtNight} onChange={(event) => set({ dimAtNight: event.target.checked })} />
            Dim the wall at night
          </label>
          {current.dimAtNight && (
            <div className="st-row st-indent">
              <span className="sheet-text">From sunset to sunrise where the dashboard knows its place, or 6 pm to 6 am.</span>
              <Choice options={STRENGTHS.map(({ strength: key, label }) => ({ key, label }))} value={strength.strength} label="How dim" onPick={(dimStrength) => set({ dimStrength })} />
            </div>
          )}
        </section>

        {config && <DailySettings config={config} edit={edit} onBook={onBook} />}

        <section className="st-section" aria-labelledby="st-power">
          <h3 className="st-head" id="st-power">
            Power
          </h3>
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
              onPick={(mode) => set(mode === "off" ? { keepAwake: false } : { keepAwake: true, awakeHours: mode === "hours" ? (current.awakeHours ?? DAY_HOURS) : null })}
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
                  onChange={(event) => event.target.value && set({ awakeHours: { from: event.target.value, to: current.awakeHours!.to } })}
                />
                <span>to</span>
                <input
                  className="field field-small st-time"
                  type="time"
                  aria-label="Screen on until"
                  value={current.awakeHours.to}
                  onChange={(event) => event.target.value && set({ awakeHours: { from: current.awakeHours!.from, to: event.target.value } })}
                />
              </span>
            </div>
          )}
          <p className="sheet-text">{awake === "off" ? "Windows turns the screen off on its own sleep timer." : awake === "always" ? "Marquee holds the screen on, day and night." : "Marquee holds the screen on in these hours. Outside them, Windows turns it off on its own sleep timer."}</p>
          <label className="check">
            <input type="checkbox" checked={current.startAtLogin} disabled={!packaged} onChange={(event) => set({ startAtLogin: event.target.checked })} />
            Start with Windows{packaged ? "" : " (in the installed app)"}
          </label>
        </section>

        <section className="st-section" aria-labelledby="st-about">
          <h3 className="st-head" id="st-about">
            About
          </h3>
          <BuildInfo />
          <div className="st-links">
            <button type="button" className="pill st-small" onClick={() => void settings.open("dashboard")}>
              Edit dashboard.yaml
            </button>
            <button type="button" className="pill st-small" onClick={() => void settings.open("config")}>
              Open config folder
            </button>
            <button type="button" className="pill st-small" onClick={() => void settings.open("log")}>
              Open engine log
            </button>
          </div>
        </section>

        <div className="sheet-actions">
          <button type="button" className="pill pill-dark" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </Sheet>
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
