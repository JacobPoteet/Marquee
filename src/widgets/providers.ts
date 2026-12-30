import type { Providers } from "./provider.ts";
import { arrProvider } from "./arr/provider.ts";
import { calendarProvider } from "./calendar/provider.ts";
import { githubProvider } from "./github/provider.ts";
import { habitsProvider } from "./habits/provider.ts";
import { journalProvider } from "./journal/provider.ts";
import { homebridgeProvider } from "./homebridge/provider.ts";
import { protectProvider } from "./protect/provider.ts";
import { homelabProvider } from "./homelab/provider.ts";
import { lunchspecialProvider } from "./lunchspecial/provider.ts";
import { newsProvider } from "./news/provider.ts";
import { piholeProvider } from "./pihole/provider.ts";
import { proxmoxProvider } from "./proxmox/provider.ts";
import { qbittorrentProvider } from "./qbittorrent/provider.ts";
import { sportsProvider } from "./sports/provider.ts";
import { stocksProvider } from "./stocks/provider.ts";
import { tautulliProvider } from "./tautulli/provider.ts";
import { clockProvider, weatherProvider } from "./weather/provider.ts";

// Server side: the providers for widget types that fetch data. Kept apart
// from views.ts so the browser bundle never pulls in server code.
export const providers: Providers = {
  homelab: homelabProvider,
  arr: arrProvider,
  qbittorrent: qbittorrentProvider,
  tautulli: tautulliProvider,
  pihole: piholeProvider,
  proxmox: proxmoxProvider,
  weather: weatherProvider,
  stocks: stocksProvider,
  news: newsProvider,
  clock: clockProvider,
  homebridge: homebridgeProvider,
  protect: protectProvider,
  sports: sportsProvider,
  calendar: calendarProvider,
  github: githubProvider,
  lunchspecial: lunchspecialProvider,
  // On its own it remembers nothing; main.ts gives it the history on disk.
  habits: habitsProvider(),
  // The same: main.ts gives it Day One.
  journal: journalProvider(),
};
