import { useCallback, useEffect, useState } from "react";
import type { ConfigState, WidgetStates } from "../../src/shared/schema.ts";
import { server } from "./server.ts";

// Stands in for src/client/useConfigState.ts in the demo build: the same
// shape, fed by the in-browser server instead of the event stream.
export function useConfigState(): { state: ConfigState | null; widgets: WidgetStates; connected: boolean; refresh: () => void } {
  const [state, setState] = useState<ConfigState | null>(() => server.state);
  const [widgets, setWidgets] = useState<WidgetStates>(() => server.widgets);

  useEffect(
    () =>
      server.subscribe({
        config: setState,
        widget: (id, next) => setWidgets((current) => ({ ...current, [id]: next })),
      }),
    [],
  );

  const refresh = useCallback(() => setState(server.state), []);
  return { state, widgets, connected: true, refresh };
}

export function reloadForUpgrade(): void {}
