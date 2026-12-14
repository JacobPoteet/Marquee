import { useEffect, useState } from "react";
import type { ConfigState } from "../shared/schema.ts";

// Subscribes to the server's event stream. The first `config` event arrives on
// connect, and a new one on every save of dashboard.yaml. EventSource
// reconnects by itself when the server restarts.
export function useConfigState(): { state: ConfigState | null; connected: boolean } {
  const [state, setState] = useState<ConfigState | null>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const events = new EventSource("/api/events");
    events.addEventListener("config", (event) => {
      setState(JSON.parse((event as MessageEvent<string>).data) as ConfigState);
      setConnected(true);
    });
    events.addEventListener("error", () => setConnected(false));
    return () => events.close();
  }, []);

  return { state, connected };
}
