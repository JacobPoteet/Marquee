import { useCallback, useEffect, useState } from "react";
import type { ConfigState, WidgetState, WidgetStates } from "../shared/schema.ts";

// The server pings every 25 s. A stream silent for longer than this has died
// without closing (a restarted server behind a proxy does that), so reconnect.
const SILENCE_MS = 60_000;

// Subscribes to the server's event stream. The first `config` event arrives on
// connect, and a new one on every save of dashboard.yaml, each with every
// widget's data after it. EventSource
// reconnects by itself when the server closes the stream; the watchdog covers
// a stream that stops without closing.
export function useConfigState(): { state: ConfigState | null; widgets: WidgetStates; connected: boolean; refresh: () => void } {
  const [state, setState] = useState<ConfigState | null>(null);
  const [widgets, setWidgets] = useState<WidgetStates>({});
  const [connected, setConnected] = useState(false);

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
        setState(JSON.parse((event as MessageEvent<string>).data) as ConfigState);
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
  }, []);

  // Reads the config once outside the stream, so a change made from this
  // screen shows at once even if the stream is slow.
  const refresh = useCallback(() => {
    fetch("/api/config")
      .then((response) => (response.ok ? (response.json() as Promise<ConfigState>) : null))
      .then((next) => {
        if (next) setState(next);
      })
      .catch(() => undefined);
  }, []);

  return { state, widgets, connected, refresh };
}

// The server now serves a newer client than this screen runs. Reloading picks
// it up; the short wait spreads the reloads of many screens a little.
export function reloadForUpgrade(): void {
  setTimeout(() => window.location.reload(), 1000 + Math.random() * 4000);
}
