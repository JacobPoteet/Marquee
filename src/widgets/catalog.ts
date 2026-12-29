import type { WidgetType } from "./schemas.ts";
import type { Unready } from "./unready.ts";

// Every widget type in words, for the list to add one from and for notes about
// dashboard.yaml. A new widget type does not compile without its line here.
//
// `ask` names settings the add form shows though they may be left out, beside
// the ones a widget cannot do without. `start` fills in what it begins with.
type Entry = { name: string; about: string; ask?: string[]; start?: Record<string, unknown> };

export const catalog: Record<Exclude<WidgetType, Unready["type"]>, Entry> = {
  clock: { name: "Clock", about: "The time and date, with the weather if you give it a place.", ask: ["weather"] },
  bookmarks: { name: "Bookmarks", about: "Links in groups, a click away.", start: { groups: [{ name: "Links", links: [{ name: "GitHub", url: "https://github.com" }] }] } },
  homelab: { name: "Homelab", about: "Which of your services are up." },
  arr: { name: "Library", about: "Sonarr, Radarr and Prowlarr: what you have, what is missing and what is coming.", ask: ["sonarr", "radarr", "prowlarr"] },
  qbittorrent: { name: "Downloads", about: "What qBittorrent is downloading, and how fast." },
  tautulli: { name: "Plex", about: "Who is watching what on Plex, through Tautulli." },
  pihole: { name: "Pi-hole", about: "How much Pi-hole blocks." },
  proxmox: { name: "Proxmox", about: "Processor, memory, storage and guests on Proxmox VE." },
  weather: { name: "Weather", about: "Now, the next hours and the days ahead." },
  stocks: { name: "Markets", about: "Quotes and headlines for the tickers you follow." },
  news: { name: "News", about: "Headlines from any RSS or Atom feeds." },
  search: { name: "Search", about: "A search box on the wall." },
  homebridge: { name: "Home", about: "Locks, doors, lights and sensors through Homebridge.", ask: ["username"] },
  protect: { name: "Cameras", about: "UniFi Protect cameras and who is at the door." },
  sports: { name: "Scores", about: "Games and results for your teams." },
  calendar: { name: "Calendar", about: "What is coming up, from any calendar with an ICS address.", start: { calendars: [{ name: "Home" }] } },
  github: { name: "GitHub", about: "Your streak, open pull requests and broken builds." },
  lunchspecial: { name: "Lunch Special", about: "Players and the week's numbers for LunchSpecial." },
  habits: { name: "Every day", about: "Habits to tick off, with their streaks." },
};

export const catalogOf = (type: string): Entry | undefined => (Object.hasOwn(catalog, type) ? catalog[type as keyof typeof catalog] : undefined);
