import { useEffect } from "react";
import type { Widget } from "../shared/schema.ts";
import { Backdrop } from "./Backdrop.tsx";
import { useConfigState } from "./useConfigState.ts";
import { Bookmarks } from "./widgets/Bookmarks.tsx";
import { Clock } from "./widgets/Clock.tsx";

export function App() {
  const { state, connected } = useConfigState();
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
            <Tile key={index} widget={widget} />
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

const defaultTitles: Partial<Record<Widget["type"], string>> = { bookmarks: "Bookmarks" };

function Tile({ widget }: { widget: Widget }) {
  const title = widget.title ?? defaultTitles[widget.type];
  return (
    <section className={`tile size-${widget.size} tile-${widget.type}`} aria-label={title ?? widget.type}>
      {title && <h2 className="tile-title">{title}</h2>}
      <TileBody widget={widget} />
    </section>
  );
}

function TileBody({ widget }: { widget: Widget }) {
  switch (widget.type) {
    case "clock":
      return <Clock widget={widget} />;
    case "bookmarks":
      return <Bookmarks widget={widget} />;
  }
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
