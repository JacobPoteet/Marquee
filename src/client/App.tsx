import { useEffect } from "react";
import type { Widget } from "../shared/schema.ts";
import { Backdrop } from "./Backdrop.tsx";
import { useConfigState } from "./useConfigState.ts";
import { useEdit, type EditApi } from "./useEdit.ts";
import { Bookmarks } from "./widgets/Bookmarks.tsx";
import { Clock } from "./widgets/Clock.tsx";

export function App() {
  const { state, connected, refresh } = useConfigState();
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
            <Tile key={index} widget={widget} index={index} edit={edit} />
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

type TileProps = { widget: Widget; index: number; edit: EditApi };

function Tile({ widget, index, edit }: TileProps) {
  const title = widget.title ?? defaultTitles[widget.type];
  // Bookmarks draws its own heading, which doubles as its edit button.
  const ownsTitle = widget.type === "bookmarks";
  return (
    <section className={`tile size-${widget.size} tile-${widget.type}`} aria-label={title ?? widget.type}>
      {title && !ownsTitle && <h2 className="tile-title">{title}</h2>}
      <TileBody widget={widget} title={title ?? ""} index={index} edit={edit} />
    </section>
  );
}

function TileBody({ widget, title, index, edit }: TileProps & { title: string }) {
  switch (widget.type) {
    case "clock":
      return <Clock widget={widget} />;
    case "bookmarks":
      // Only the first page shows today, so its index is always 0.
      return <Bookmarks widget={widget} title={title} page={0} index={index} edit={edit} />;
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
