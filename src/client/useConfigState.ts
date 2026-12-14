import { useCallback, useEffect, useState } from "react";
import type { ConfigState } from "../shared/schema.ts";

// The server pings every 25 s. A stream silent for longer than this has died
// without closing (a restarted server behind a proxy does that), so reconnect.
const SILENCE_MS = 60_000;

// Subscribes to the server's event stream. The first `config` event arrives on
// connect, and a new one on every save of dashboard.yaml. EventSource
// reconnects by itself when the server closes the stream; the watchdog covers
// a stream that stops without closing.
export function useConfigState(): { state: ConfigState | null; connected: boolean; refresh: () => void } {
  const [state, setState] = useState<ConfigState | null>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    let events: EventSource;
    let lastSeen = Date.now();
    const open = () => {
      events = new EventSource("/api/events");
      events.addEventListener("config", (event) => {
        lastSeen = Date.now();
        setState(JSON.parse((event as MessageEvent<string>).data) as ConfigState);
        setConnected(true);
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

  return { state, connected, refresh };
}
