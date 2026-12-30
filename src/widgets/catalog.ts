import type { WidgetType } from "./schemas.ts";
import type { Unready } from "./unready.ts";

// Every widget type in words, for the list to add one from and for notes about
// dashboard.yaml. A new widget type does not compile without its line here.
//
// `ask` names settings the add form shows though they may be left out, beside
// the ones a widget cannot do without. `start` fills in what it begins with.
//
// `form` is how its settings read in the widget menu, by field, or `list.field`
// inside a list or a group. A field with nothing here goes by its own name.
type Entry = { name: string; about: string; ask?: string[]; start?: Record<string, unknown>; form?: Record<string, FieldWords> };

export type FieldWords = {
  label?: string;
  // What its number counts. `every` counts seconds unless it says so here.
  unit?: string;
  // How a choice's values read, where the bare value would not say.
  words?: Record<string, string>;
  // The other field of the row whose first value this one keeps (Field.follows).
  follows?: string;
};

export const catalog: Record<Exclude<WidgetType, Unready["type"]>, Entry> = {
  clock: { name: "Clock", about: "The time and date, with the weather if you give it a place.", ask: ["weather"], form: { "weather.every": { unit: "min" } } },
  bookmarks: { name: "Bookmarks", about: "Links in groups, a click away.", start: { groups: [{ name: "Links", links: [{ name: "GitHub", url: "https://github.com" }] }] } },
  homelab: { name: "Homelab", about: "Which of your services are up.", form: { "services.check": { label: "Check instead" } } },
  arr: { name: "Library", about: "Sonarr, Radarr and Prowlarr: what you have, what is missing and what is coming.", ask: ["sonarr", "radarr", "prowlarr"] },
  qbittorrent: { name: "Downloads", about: "What qBittorrent is downloading, and how fast." },
  tautulli: { name: "Plex", about: "Who is watching what on Plex, through Tautulli." },
  pihole: { name: "Pi-hole", about: "How much Pi-hole blocks." },
  proxmox: { name: "Proxmox", about: "Processor, memory, storage and guests on Proxmox VE." },
  weather: { name: "Weather", about: "Now, the next hours and the days ahead.", form: { every: { unit: "min" } } },
  stocks: { name: "Markets", about: "Quotes and headlines for the tickers you follow." },
  news: {
    name: "News",
    about: "Headlines from any RSS or Atom feeds.",
    form: {
      every: { unit: "min" },
      max_age: { label: "Oldest story", unit: "h" },
      top_minutes: { label: "Top story for", unit: "min" },
      "feeds.top": { label: "May be the top story" },
      "feeds.only": { label: "Only stories matching" },
      "feeds.skip": { label: "Skip headlines with" },
      "feeds.max_age": { label: "Oldest story", unit: "h" },
    },
  },
  search: { name: "Search", about: "A search box on the wall." },
  homebridge: { name: "Home", about: "Locks, doors, lights and sensors through Homebridge.", ask: ["username"], form: { alert: { unit: "min" } } },
  protect: { name: "Cameras", about: "UniFi Protect cameras and who is at the door." },
  sports: { name: "Scores", about: "Games and results for your teams.", form: { before: { unit: "min" }, after: { unit: "min" } } },
  calendar: { name: "Calendar", about: "What is coming up, from any calendar with an ICS address.", start: { calendars: [{ name: "Home" }] }, form: { every: { unit: "min" }, soon: { unit: "min" } } },
  github: { name: "GitHub", about: "Your streak, open pull requests and broken builds." },
  lunchspecial: { name: "Lunch Special", about: "Players and the week's numbers for LunchSpecial." },
  habits: {
    name: "Every day",
    about: "Habits to tick off, with their streaks.",
    form: {
      again: { label: "Remind again after", unit: "min" },
      quiet: { label: "No reminders from" },
      "habits.ticks": { label: "Ticked by", words: { hand: "Hand", timer: "Writing timer", passage: "Daily passage" } },
      "habits.outside": { label: "Outdoors, so mind the weather" },
      "habits.minutes": { label: "Takes", unit: "min" },
      "habits.remind": { label: "Remind from" },
      "habits.was": { follows: "name" },
    },
  },
  journal: {
    name: "Journal",
    about: "How often you write in Day One, and what you wrote on this day in years past.",
    ask: ["journals"],
    form: { journals: { label: "Day One journals" }, on_this_day: { label: "On this day" }, sync: { label: "Look for new entries every", unit: "min" } },
  },
};

export const catalogOf = (type: string): Entry | undefined => (Object.hasOwn(catalog, type) ? catalog[type as keyof typeof catalog] : undefined);
