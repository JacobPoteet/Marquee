import type { Recap } from "../../shared/daily.ts";
import type { Provider } from "../provider.ts";
import type { WidgetOf } from "../schemas.ts";
import { checkService } from "./check.ts";
import type { HomelabData, ServiceStatus } from "./schema.ts";

type Homelab = WidgetOf<"homelab">;

// A service counts as down for the wall once it has failed this long.
export const DOWN_FOR = 60_000;

// Outages the daily page can look back on, kept in memory for a day.
type Outage = { key: string; name: string; from: string | null; to: string | null };
const OUTAGES = "outages";
const KEEP_MS = 24 * 60 * 60_000;

// Opens an outage as a service goes down and closes it when it returns. One
// that was down at the first check went down at a time nobody saw.
function note(outages: Outage[], name: string, key: string, last: ServiceStatus | undefined, now: ServiceStatus): void {
  if (last?.up === now.up) return;
  if (!now.up) outages.push({ key, name, from: last ? now.since : null, to: null });
  else for (const each of outages) if (each.key === key && each.to === null) each.to = now.since;
}

export const homelabProvider: Provider<Homelab> = {
  every: (widget) => widget.every * 1000,
  activity: {
    level: (_widget, data, now) =>
      (data as HomelabData).services.some((s) => !s.up && now - Date.parse(s.since) >= DOWN_FOR) ? "alert" : "quiet",
    settle: 2 * 60_000,
  },
  recap(_widget, { since, until, memory }) {
    const outages = (memory.get(OUTAGES) as Outage[] | undefined) ?? [];
    return outages.flatMap(({ name, from, to }): Recap[] => {
      const began = from === null ? since : Date.parse(from);
      const ended = to === null ? until : Date.parse(to);
      // A check that failed once is not an outage.
      if (began >= until || ended < since || (from !== null && ended - began < DOWN_FOR)) return [];
      // One seen only from its middle and already over has nothing to tell.
      if (from === null && to !== null) return [];
      // A clock time from before the night would read as if it were in it.
      return [{ kind: "down", name, from: began < since ? null : from, to }];
    });
  },
  async fetch(widget, signal, memory): Promise<HomelabData> {
    const results = await Promise.all(widget.services.map((service) => checkService(service.check ?? service.url, signal)));
    const now = new Date().toISOString();
    const outages = ((memory.get(OUTAGES) as Outage[] | undefined) ?? []).filter((o) => o.to === null || Date.now() - Date.parse(o.to) < KEEP_MS);
    memory.set(OUTAGES, outages);
    const services = results.map((result, i): ServiceStatus => {
      // Memory follows the service's name and target, so reordering the list
      // in dashboard.yaml keeps each service's own time of change.
      const service = widget.services[i]!;
      const key = `${service.name}\n${service.check ?? service.url}`;
      const last = memory.get(key) as ServiceStatus | undefined;
      const since = last && last.up === result.up ? last.since : now;
      const status: ServiceStatus = result.up
        ? { up: true, ms: result.ms, since }
        : { up: false, reason: result.reason, since };
      memory.set(key, status);
      note(outages, service.name, key, last, status);
      return status;
    });
    return { services };
  },
};
