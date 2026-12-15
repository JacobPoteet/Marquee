import { useEffect, useState, type ComponentType } from "react";
import { widgetId, type Widget, type WidgetState } from "../shared/schema.ts";
import { views, type ViewProps } from "../widgets/views.ts";
import { Backdrop } from "./Backdrop.tsx";
import { useConfigState } from "./useConfigState.ts";
import { useEdit, type EditApi } from "./useEdit.ts";

export function App() {
  const { state, widgets, connected, refresh } = useConfigState();
  const edit = useEdit(refresh);
  const config = state?.config ?? null;

  useEffect(() => {
    if (!config) return;
    document.title = config.title;
    document.documentElement.dataset.tiles = config.tiles;
  }, [config]);

  return (
    <>
      <Backdrop background={config?.background} />
      {config?.pages[0] && (
        <main className="wall">
          {config.pages[0].widgets.map((widget, index) => (
            <Tile key={index} widget={widget} index={index} state={widgets[widgetId(0, index)]} edit={edit} />
          ))}
        </main>
      )}
      {state && state.errors.length > 0 && <ConfigErrors errors={state.errors} />}
      {!connected && state && (
        <p className="notice notice-offline" role="status">
          <span className="dot" />
          Reconnecting to Marquee
        </p>
      )}
      {!state && <p className="loading">Connecting</p>}
    </>
  );
}

type TileProps = { widget: Widget; index: number; state: WidgetState | undefined; edit: EditApi };

// The frame every widget shares: the glass tile, its italic name, and the
// loading, stale and error states, so a widget's view only draws its data.
function Tile({ widget, index, state, edit }: TileProps) {
  const view = views[widget.type];
  const title = widget.title ?? view.title;
  const View = view.component as ComponentType<ViewProps<Widget["type"]>>;
  const Aside = view.aside as ComponentType<ViewProps<Widget["type"]>> | undefined;
  const props: ViewProps<Widget["type"]> = { widget, state, title: title ?? "", page: 0, index, edit };
  // A view that owns its state draws through loading and failure itself.
  const status = view.ownsState ? undefined : state?.status;
  const failed = status === "error";
  const waiting = status === "loading";

  return (
    <section
      className={`tile size-${widget.size} tile-${widget.type}${failed ? " tile-error" : ""}${status === "stale" ? " tile-stale" : ""}`}
      aria-label={title ?? widget.type}
      aria-busy={waiting || undefined}
    >
      {(title && !view.ownsTitle) || status === "stale" ? (
        <div className="tile-head">
          {title && !view.ownsTitle && <h2 className="tile-title">{title}</h2>}
          {status === "stale" ? (
            <Age since={state?.updatedAt} reason={state?.error} />
          ) : (
            Aside && status === "ok" && <Aside {...props} />
          )}
        </div>
      ) : null}
      {failed ? (
        <div className="tile-problem">
          <span className="tile-problem-head">Can't connect</span>
          <span className="tile-problem-reason">{state?.error}</span>
        </div>
      ) : waiting ? (
        <span className="tile-waiting">Loading</span>
      ) : (
        <View {...props} />
      )}
    </section>
  );
}

// "4 min old" on a tile whose last fetch failed, with the reason on hover.
function Age({ since, reason }: { since: string | undefined; reason: string | undefined }) {
  const now = useNow(30_000);
  const minutes = since ? Math.max(1, Math.round((now - Date.parse(since)) / 60_000)) : null;
  const label = minutes === null ? "Out of date" : minutes < 60 ? `${minutes} min old` : `${Math.round(minutes / 60)} h old`;
  return (
    <span className="tile-age" title={reason}>
      {label}
    </span>
  );
}

function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

function ConfigErrors({ errors }: { errors: string[] }) {
  return (
    <div className="notice notice-error" role="alert">
      <strong>dashboard.yaml has {errors.length === 1 ? "a problem" : `${errors.length} problems`}</strong>
      <ul>
        {errors.map((error) => (
          <li key={error}>{error}</li>
        ))}
      </ul>
    </div>
  );
}
