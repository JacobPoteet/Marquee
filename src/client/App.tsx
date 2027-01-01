import { useCallback, useEffect, useState, type ComponentType, type CSSProperties, type ReactNode } from "react";
import { AnimatePresence, usePresence } from "motion/react";
import type { Widget, WidgetState, WidgetStates } from "../shared/schema.ts";
import { catalogOf } from "../widgets/catalog.ts";
import { views, type ViewProps } from "../widgets/views.ts";
import { SearchBox, startsSearch, TYPE_TO_SEARCH } from "../widgets/search/View.tsx";
import { engineName } from "../widgets/search/match.ts";
import { isTicker, span } from "../widgets/placement.ts";
import { Boundary } from "./Boundary.tsx";
import { reportFault } from "./faults.ts";
import { Backdrop, useWallpaper, type Theme } from "./Backdrop.tsx";
import { isNight } from "../shared/sun.ts";
import { followedPhase, placeOf } from "../shared/wallpaper.ts";
import { pretend } from "./pretend.ts";
import { useAwake } from "./useAwake.ts";
import { DailyButton, DailyLayer, DailyNote } from "./daily/DailyPage.tsx";
import { OPEN_DAILY, useDaily } from "./daily/useDaily.ts";
import { openingOf, useOpening } from "./daily/useOpening.ts";
import { HabitsButton } from "../widgets/habits/Sheet.tsx";
import { JournalReader } from "../widgets/journal/Reader.tsx";
import { habitsOn } from "../widgets/habits/useHabits.ts";
import { onEscape } from "./escape.ts";
import { useConfigState } from "./useConfigState.ts";
import { useEdit, type EditApi } from "./useEdit.ts";
import { useLayout, type Placement } from "./useLayout.ts";
import { WallpaperPanel } from "./Wallpapers.tsx";
import { SettingsButton, useDesktop, useDesktopEffects } from "./Settings.tsx";
import { SetupSheet, useSetup } from "./Setup.tsx";
import { useNow } from "./useNow.ts";

export function App() {
  const { state, widgets, connected, refresh } = useConfigState();
  const edit = useEdit(refresh);
  const config = state?.config ?? null;
  const setup = useSetup(edit, state);
  useAwake();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => onEscape(event);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // The daily page and the opening come before the wall, which waits off the
  // page until they are done.
  const { sendHabit } = edit;
  const tracked = config?.pages[0]?.widgets.some((widget) => widget.type === "habits") === true;
  const finished = useCallback((by: "timer" | "passage", day: string) => void (tracked && sendHabit({ op: "auto", by, day })), [tracked, sendHabit]);
  const daily = useDaily(config, state !== null, finished);
  const { on: hasDaily, open: openDaily } = daily;
  useEffect(() => {
    if (!hasDaily) return;
    window.addEventListener(OPEN_DAILY, openDaily);
    return () => window.removeEventListener(OPEN_DAILY, openDaily);
  }, [hasDaily, openDaily]);
  const [picture, setPicture] = useState(false);
  const onShown = useCallback(() => setPicture(true), []);
  const decided = daily.stage !== "deciding";
  const opening = openingOf(config?.daily?.opening ?? "full");
  const act = useOpening({ decided, first: daily.first, mode: opening, picture });
  const onWall = daily.stage === "wall" && (act === "settled" || act === "over");

  const pageWidgets = onWall ? config?.pages[0]?.widgets : undefined;
  const { places, hidden, overfull } = useLayout(pageWidgets ?? NONE, widgets, (config?.director?.gap ?? 20) * 1000);
  // News or stocks shown as a ticker, in a band under the grid.
  const tickers = (pageWidgets ?? NONE).flatMap((widget, index) => (isTicker(widget) && !hidden.has(index) ? [{ widget, index }] : []));
  const [floating, setFloating] = useState<string | null>(null);

  // Typing anywhere on the wall opens search: the search tile takes the key,
  // or, with none on the page, a floating box opens.
  useEffect(() => {
    if (!pageWidgets) return;
    const onKey = (event: KeyboardEvent) => {
      if (!startsSearch(event)) return;
      const taken = !window.dispatchEvent(new CustomEvent(TYPE_TO_SEARCH, { detail: event.key, cancelable: true }));
      event.preventDefault();
      if (!taken) setFloating((open) => open ?? event.key);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pageWidgets]);

  useEffect(() => {
    if (!config) return;
    document.title = config.title;
    document.documentElement.dataset.tiles = config.tiles;
  }, [config]);

  const theme = useTheme(config?.theme ?? "light");
  const place = config ? placeOf(config) : null;
  const sun = useSunPhase(theme, place?.latitude, place?.longitude);
  const dusk = useDark(theme, sun);
  // The day's first page opens on the wallpaper's night.
  const before = decided && daily.first && opening === "full" && (act === "dark" || act === "night");
  const phase = before && sun !== null ? 0 : sun;
  const dark = before || dusk;
  // The Windows app's own settings, in its own window only.
  const desktop = useDesktop();
  const veil = useDesktopEffects(desktop.state?.settings ?? null, place);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, [dark]);
  useEffect(() => {
    const root = document.documentElement;
    if (act === "over") delete root.dataset.act;
    else root.dataset.act = act;
    if (onWall) delete root.dataset.daily;
    else root.dataset.daily = "";
  }, [act, onWall]);

  const background = decided ? config?.background : undefined;
  const wallpaper = useWallpaper(background, dark, phase, act === "dark" && opening !== "off");
  const { source, dynamics, cycle } = wallpaper;

  return (
    <>
      <Backdrop
        known={config !== null && decided}
        background={background}
        dark={dark}
        wallpaper={wallpaper}
        onShown={onShown}
      />
      {act !== "over" && <div className="opening-cover" aria-hidden="true" />}
      <SettingsButton
        desktop={desktop}
        config={config}
        edit={edit}
        onBook={daily.refresh}
        setup={setup}
        widgets={
          pageWidgets
            ? { widgets: pageWidgets, states: widgets, hidden, turns: config?.director?.spotlight === false ? null : { stay: config?.director?.stay ?? 15, clutter: config?.director?.clutter ?? "balanced" }, edit, setup }
            : null
        }
        wallpaper={
          <WallpaperPanel
            background={background}
            theme={theme}
            following={phase !== null}
            place={place}
            dynamics={dynamics}
            shown={source.image ?? null}
            chosen={source.key}
            photos={cycle.count}
            current={source.folder ? cycle.current : null}
            onNext={cycle.skip}
            edit={edit}
          />
        }
      />
      <SetupSheet setup={setup} edit={edit} ready={onWall} />
      <DailyButton daily={daily} />
      {pageWidgets && <HabitsButton data={habitsOn(pageWidgets, widgets)} edit={edit} left={daily.on ? "4.5rem" : "2.5rem"} />}
      {pageWidgets && <JournalReader widgets={pageWidgets} edit={edit} />}
      <DailyNote daily={daily} raised={tickers.length > 0} />
      {config?.daily && <DailyLayer daily={daily} config={config} states={widgets} place={place} act={act} edit={edit} />}
      <AnimatePresence>
        {onWall && config?.pages[0] && (
          <Screen key="wall" ticker={tickers.length > 0} arrives={opening !== "off"}>
            <main className="wall">
              {config.pages[0].widgets.map((widget, index) =>
                isTicker(widget) || hidden.has(index) ? null : (
                  <Tile
                    key={widget.id}
                    widget={widget}
                    place={places[index]}
                    index={index}
                    state={widgets[widget.id]}
                    edit={edit}
                    page={config.pages[0]!.widgets}
                    states={widgets}
                  />
                ),
              )}
            </main>
            {tickers.length > 0 && (
              <footer className="tickers">
                {tickers.map(({ widget, index }) => (
                  <Tile key={widget.id} widget={widget} place={undefined} index={index} state={widgets[widget.id]} edit={edit} page={config.pages[0]!.widgets} states={widgets} band />
                ))}
              </footer>
            )}
          </Screen>
        )}
      </AnimatePresence>
      {floating !== null && pageWidgets && (
        <div className="search-floating">
          <SearchBox widgets={pageWidgets} engine="google" engineLabel={engineName("google")} newTab initial={floating} autoFocus onDone={() => setFloating(null)} />
        </div>
      )}
      {state && state.errors.length > 0 && <ConfigErrors errors={state.errors} />}
      {overfull && state?.errors.length === 0 && (
        <p className="notice notice-error" role="status">
          The tiles on this page need more than the {overfull.cells} cells the grid has, even shrunk to small. Remove some in dashboard.yaml.
        </p>
      )}
      {!connected && state && (
        <p className="notice notice-offline" role="status">
          <span className="dot" />
          Reconnecting to Marquee
        </p>
      )}
      {!state && <p className="loading">Connecting</p>}
      {desktop.state?.settings.dimAtNight && <div className="night-veil" style={{ opacity: veil }} aria-hidden="true" />}
    </>
  );
}

const NONE: readonly Widget[] = [];
// As long as the tiles take to fade; daily.css has it too.
const WALL_LEAVES_MS = 700;

// The wall's own box. Its tiles rise one after another as it first appears,
// and only then: one that joins later has its own way in. When the daily page
// opens over them they fade as they were, rather than vanish.
function Screen({ ticker, arrives, children }: { ticker: boolean; arrives: boolean; children: ReactNode }) {
  const [arriving, setArriving] = useState(arrives);
  const [after] = useState(() => document.querySelector(".dp") !== null);
  useEffect(() => {
    const id = setTimeout(() => setArriving(false), 2600);
    return () => clearTimeout(id);
  }, []);
  const [present, remove] = usePresence();
  useEffect(() => {
    if (present) return;
    const id = setTimeout(remove, WALL_LEAVES_MS);
    return () => clearTimeout(id);
  }, [present, remove]);
  return (
    <div className={`screen${ticker ? " screen-ticker" : ""}${arriving ? " is-arriving" : ""}${after ? " is-after" : ""}${present ? "" : " is-leaving"}`} inert={!present}>
      {children}
    </div>
  );
}

// The config's theme, unless `?theme=dark` (or light, auto) in the address
// overrides it on this screen alone.
function useTheme(configured: Theme): Theme {
  const asked = new URLSearchParams(location.search).get("theme");
  return asked === "light" || asked === "dark" || asked === "auto" ? asked : configured;
}

// Where the sun is in its day, checked each minute, while the wall follows
// it: `auto` with a place. `?at=18:30` pretends the clock reads that time
// today, to see a dynamic wallpaper through the day without waiting.
function useSunPhase(theme: Theme, latitude: number | undefined, longitude: number | undefined): number | null {
  const now = useNow(60_000);
  if (latitude === undefined || longitude === undefined) return null;
  return followedPhase(theme, { latitude, longitude }, pretend(now));
}

// Whether the wall is dark: a fixed theme, the sun for `auto` when the wall
// knows its place, or else the screen's system appearance.
function useDark(theme: Theme, phase: number | null): boolean {
  const [system, setSystem] = useState(() => matchMedia("(prefers-color-scheme: dark)").matches);
  useEffect(() => {
    const query = matchMedia("(prefers-color-scheme: dark)");
    const change = () => setSystem(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  if (theme !== "auto") return theme === "dark";
  return phase !== null ? isNight(phase) : system;
}

type TileProps = { widget: Widget; place: Placement | undefined; index: number; state: WidgetState | undefined; edit: EditApi; page: readonly Widget[]; states: WidgetStates; band?: boolean };

// The frame every widget shares: the glass tile, its italic name, and the
// loading, stale and error states, so a widget's view only draws its data.
// A `band` tile is a ticker: one line across the bottom of the screen.
function Tile({ widget: configured, place, index, state, edit, page, states, band = false }: TileProps) {
  // The view draws at the size the wall gave the tile, which follows activity.
  const widget = place && place.size !== configured.size ? ({ ...configured, size: place.size } as Widget) : configured;
  const view = views[widget.type];
  const title = widget.title ?? (widget.type === "unready" ? catalogOf(widget.of)?.name : view.title);
  const View = view.component as ComponentType<ViewProps<Widget["type"]>>;
  const Aside = view.aside as ComponentType<ViewProps<Widget["type"]>> | undefined;
  // The registry pairs each type with its own data, which TypeScript cannot follow.
  const props = { widget, state, title: title ?? "", page: 0, index, edit, widgets: page, states } as ViewProps<Widget["type"]>;
  // A view that owns its state draws through loading and failure itself.
  const status = view.ownsState ? undefined : state?.status;
  const failed = status === "error";
  const waiting = status === "loading";

  return (
    <section
      className={`tile ${band ? "tile-band" : `size-${widget.size}`} tile-${widget.type}${failed ? " tile-error" : ""}${status === "stale" ? " tile-stale" : ""}${place?.ring ? " tile-ring" : ""}`}
      style={{
        gridColumn: place?.col === undefined ? undefined : `${place.col + 1} / span ${span[widget.size].w}`,
        gridRow: place?.row === undefined ? undefined : `${place.row + 1} / span ${span[widget.size].h}`,
        viewTransitionName: `tile-${widget.id.replace(".", "-")}`,
        "--at": index,
      } as CSSProperties}
      aria-label={title ?? widget.type.charAt(0).toUpperCase() + widget.type.slice(1)}
      aria-busy={waiting || undefined}
    >
      {title || status === "stale" ? (
        <div className="tile-head">
          {title && <h2 className="tile-title">{title}</h2>}
          {status === "stale" ? (
            <Age since={state?.updatedAt} reason={state?.error} />
          ) : (
            Aside && status === "ok" && (
              <Boundary of={state} fallback={null} onError={(error) => reportFault("tile", widget.type, error)}>
                <Aside {...props} />
              </Boundary>
            )
          )}
        </div>
      ) : null}
      {failed ? (
        <div className="tile-problem">
          <span className="tile-problem-head">Not answering</span>
          <span className="tile-problem-reason">{state?.error ? `${state.error}. Marquee keeps trying every ${every(state.every)}.` : `Marquee keeps trying.`}</span>
        </div>
      ) : waiting ? (
        <span className="tile-waiting">Loading</span>
      ) : (
        <Boundary
          of={state ?? configured}
          onError={(error) => reportFault("tile", widget.type, error)}
          fallback={
            <div className="tile-problem">
              <span className="tile-problem-head">Can't draw this</span>
              <span className="tile-problem-reason">Marquee tries again when there is something new.</span>
            </div>
          }
        >
          <View {...props} />
        </Boundary>
      )}
    </section>
  );
}

// "4 min old" in clay on a tile whose last fetch failed. The figures under it
// go grey, so an old rise or fall stops looking like news. The reason shows on
// hover and is read out with the label.
function Age({ since, reason }: { since: string | undefined; reason: string | undefined }) {
  const now = useNow(30_000);
  const minutes = since ? Math.max(1, Math.round((now - Date.parse(since)) / 60_000)) : null;
  const label = minutes === null ? "Out of date" : minutes < 60 ? `${minutes} min old` : `${Math.round(minutes / 60)} h old`;
  return (
    <span className="tile-age" title={reason ? `Not updating: ${reason}` : undefined} aria-label={reason ? `${label}, not updating: ${reason}` : label}>
      {label}
    </span>
  );
}

// "30 s" or "5 min": how often the server asks again.
function every(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return seconds < 60 ? `${seconds} s` : `${Math.round(seconds / 60)} min`;
}

function ConfigErrors({ errors }: { errors: string[] }) {
  return (
    <div className="notice notice-error" role="alert">
      <strong>Marquee cannot read dashboard.yaml, so this is the last good version</strong>
      <ul>
        {errors.map((error) => (
          <li key={error}>{error}</li>
        ))}
      </ul>
    </div>
  );
}
