import type { WidgetType } from "../../src/shared/schema.ts";
import type { EventName } from "./data.ts";
import { server } from "./server.ts";

// Click a tile on the demo wall and something happens to it. Each pokeable
// widget has the event it flips and what a click will do, off and on.
const pokes: Partial<Record<WidgetType, { event: EventName; on: string; off: string }>> = {
  homelab: { event: "outage", on: "Kill the NAS", off: "Bring it back" },
  tautulli: { event: "watch", on: "Press play", off: "Stop the movies" },
  qbittorrent: { event: "download", on: "Start a download", off: "Cancel it" },
  news: { event: "breaking", on: "Break a story", off: "Yesterday's news" },
  homebridge: { event: "leak", on: "Spring a leak", off: "Mop it up" },
  proxmox: { event: "hot", on: "Melt the CPU", off: "Cool it down" },
  arr: { event: "imported", on: "Add an episode", off: "Clear it" },
  stocks: { event: "rally", on: "Move the market", off: "Calm the market" },
  sports: { event: "game", on: "Kick off", off: "Blow the whistle" },
  calendar: { event: "meeting", on: "Call a meeting", off: "Skip the meeting" },
  habits: { event: "walk", on: "Sit back down", off: "Later" },
  journal: { event: "memory", on: "Look back", off: "Back to today" },
  github: { event: "pull", on: "Open a pull request", off: "Merge it" },
};

export type Poke = { type: WidgetType; label: string; run: () => void };

export function pokeOf(element: Element | null | undefined): Poke | null {
  const tile = element?.closest(".tile");
  const type = tile && ([...tile.classList].find((name) => name.startsWith("tile-") && name.slice(5) in labels)?.slice(5) as WidgetType | undefined);
  if (!type) return null;
  if (type === "clock" || type === "weather") {
    return { type, label: server.dark ? "Lights on" : "Lights off", run: () => server.setDark(!server.dark) };
  }
  const { event, on, off } = pokes[type]!;
  // Plex takes a second viewer before it stops.
  if (type === "tautulli" && server.switches.watch !== null && server.switches.watch2 === null) {
    return { type, label: "Add a viewer", run: () => server.set("watch2", true) };
  }
  const up = server.switches[event] !== null;
  return { type, label: up ? off : on, run: () => server.set(event, !up) };
}

const labels: Record<string, unknown> = { ...pokes, clock: true, weather: true };
