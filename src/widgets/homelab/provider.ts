import type { Provider } from "../provider.ts";
import type { WidgetOf } from "../schemas.ts";
import { checkService } from "./check.ts";
import type { HomelabData, ServiceStatus } from "./schema.ts";

// Keeps this many checks per service for the history strip.
export const HISTORY = 24;

type Homelab = WidgetOf<"homelab">;

// A service counts as down for the wall once it has failed this long.
export const DOWN_FOR = 60_000;

export const homelabProvider: Provider<Homelab> = {
  every: (widget) => widget.every * 1000,
  activity: {
    level: (_widget, data, now) =>
      (data as HomelabData).services.some((s) => !s.up && now - Date.parse(s.since) >= DOWN_FOR) ? "alert" : "quiet",
    settle: 2 * 60_000,
  },
  // On a still wall, a large tile shows each service's recent checks.
  spotlight: { has: (_widget, data) => (data as HomelabData).services.length > 0 && (data as HomelabData).services.every((s) => s.up) },
  async fetch(widget, signal, memory): Promise<HomelabData> {
    const results = await Promise.all(widget.services.map((service) => checkService(service.check ?? service.url, signal)));
    const now = new Date().toISOString();
    const services = results.map((result, i): ServiceStatus => {
      // History follows the service's name and target, so reordering the
      // list in dashboard.yaml keeps each service's own strip.
      const service = widget.services[i]!;
      const key = `${service.name}\n${service.check ?? service.url}`;
      const last = memory.get(key) as ServiceStatus | undefined;
      const history = [...(last?.history ?? []), result.up].slice(-HISTORY);
      const since = last && last.up === result.up ? last.since : now;
      const status: ServiceStatus = result.up
        ? { up: true, ms: result.ms, since, history }
        : { up: false, reason: result.reason, since, history };
      memory.set(key, status);
      return status;
    });
    return { services };
  },
};
