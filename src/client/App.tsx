import { useEffect, type CSSProperties } from "react";
import type { Widget } from "../shared/schema.ts";
import { Sky } from "./board/Sky.tsx";
import { useConfigState } from "./useConfigState.ts";
import { Bookmarks } from "./widgets/Bookmarks.tsx";
import { Clock } from "./widgets/Clock.tsx";

export function App() {
  const { state, connected } = useConfigState();
  const config = state?.config ?? null;

  useEffect(() => {
    if (config) document.title = config.title;
  }, [config]);

  return (
    <>
      <Sky config={config} />
      <main className="dashboard">
        {state && state.errors.length > 0 && <ConfigErrors errors={state.errors} />}
        {!connected && state && <p className="banner banner-offline">Reconnecting to the server</p>}
        {config?.pages[0] && (
          <div className="grid">
            {config.pages[0].widgets.map((widget, index) => (
              <WidgetFrame key={index} widget={widget} />
            ))}
          </div>
        )}
        {!state && <p className="loading">Connecting</p>}
      </main>
    </>
  );
}

function WidgetFrame({ widget }: { widget: Widget }) {
  const style = { gridColumn: `span ${widget.span}`, gridRow: `span ${widget.rows}` } as CSSProperties;
  return (
    <section className={`widget widget-${widget.type}`} style={style}>
      {widget.title && <h2 className="widget-plate">{widget.title}</h2>}
      <WidgetBody widget={widget} />
    </section>
  );
}

function WidgetBody({ widget }: { widget: Widget }) {
  switch (widget.type) {
    case "clock":
      return <Clock widget={widget} />;
    case "bookmarks":
      return <Bookmarks widget={widget} />;
  }
}

function ConfigErrors({ errors }: { errors: string[] }) {
  return (
    <div className="banner banner-error" role="alert">
      <strong>dashboard.yaml has {errors.length === 1 ? "an error" : `${errors.length} errors`}</strong>
      <ul>
        {errors.map((error) => (
          <li key={error}>{error}</li>
        ))}
      </ul>
    </div>
  );
}
