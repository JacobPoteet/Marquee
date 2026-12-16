import { useCallback, useEffect, useRef, useState } from "react";
import { widgetId, type ConfigState, type DashboardConfig, type WidgetState, type WidgetStates } from "../shared/schema.ts";

// The server pings every 25 s. A stream silent for longer than this has died
// without closing (a restarted server behind a proxy does that), so reconnect.
const SILENCE_MS = 60_000;

// Subscribes to the server's event stream. The first `config` event arrives on
// connect, and a new one on every save of dashboard.yaml. EventSource
// reconnects by itself when the server closes the stream; the watchdog covers
// a stream that stops without closing.
export function useConfigState(): { state: ConfigState | null; widgets: WidgetStates; connected: boolean; refresh: () => void } {
  const [state, setState] = useState<ConfigState | null>(null);
  const [widgets, setWidgets] = useState<WidgetStates>({});
  const [connected, setConnected] = useState(false);
  const last = useRef<DashboardConfig | null>(null);

  // A widget whose config changed in its place, such as one moved up the
  // list, loses the data the old one left there, so it never draws another
  // widget's data. The server sends its own state as soon as it starts.
  const accept = useCallback((next: ConfigState) => {
    const before = last.current;
    last.current = next.config;
    setState(next);
    const stale = changedIds(before, next.config);
    if (stale.length === 0) return;
    setWidgets((current) => Object.fromEntries(Object.entries(current).filter(([id]) => !stale.includes(id))));
  }, []);

  useEffect(() => {
    let events: EventSource;
    let lastSeen = Date.now();
    let build: string | null | undefined;
    const open = () => {
      events = new EventSource("/api/events");
      events.addEventListener("hello", (event) => {
        lastSeen = Date.now();
        const next = (JSON.parse((event as MessageEvent<string>).data) as { build: string | null }).build;
        if (build === undefined) build = next;
        else if (next !== null && next !== build) reloadForUpgrade();
      });
      events.addEventListener("config", (event) => {
        lastSeen = Date.now();
        accept(JSON.parse((event as MessageEvent<string>).data) as ConfigState);
        setConnected(true);
      });
      events.addEventListener("widgets", (event) => {
        lastSeen = Date.now();
        setWidgets(JSON.parse((event as MessageEvent<string>).data) as WidgetStates);
      });
      events.addEventListener("widget", (event) => {
        lastSeen = Date.now();
        const { id, state: next } = JSON.parse((event as MessageEvent<string>).data) as { id: string; state: WidgetState };
        setWidgets((current) => ({ ...current, [id]: next }));
      });
      events.addEventListener("ping", () => {
        lastSeen = Date.now();
      });
      events.addEventListener("error", () => setConnected(false));
    };
    open();
    const watchdog = setInterval(() => {
      if (Date.now() - lastSeen < SILENCE_MS) return;
      events.close();
      setConnected(false);
      lastSeen = Date.now();
      open();
    }, 10_000);
    return () => {
      clearInterval(watchdog);
      events.close();
    };
  }, [accept]);

  // Reads the config once outside the stream, so a change made from this
  // screen shows at once even if the stream is slow.
  const refresh = useCallback(() => {
    fetch("/api/config")
      .then((response) => (response.ok ? (response.json() as Promise<ConfigState>) : null))
      .then((next) => {
        if (next) accept(next);
      })
      .catch(() => undefined);
  }, [accept]);

  return { state, widgets, connected, refresh };
}

// The ids whose widget differs between two configs: moved, changed or gone.
export function changedIds(before: DashboardConfig | null, after: DashboardConfig | null): string[] {
  if (!before) return [];
  const ids: string[] = [];
  before.pages.forEach((page, p) => {
    page.widgets.forEach((widget, w) => {
      if (JSON.stringify(widget) !== JSON.stringify(after?.pages[p]?.widgets[w])) ids.push(widgetId(p, w));
    });
  });
  return ids;
}

// The server now serves a newer client than this screen runs. Reloading picks
// it up; the short wait spreads the reloads of many screens a little.
export function reloadForUpgrade(): void {
  setTimeout(() => window.location.reload(), 1000 + Math.random() * 4000);
}
