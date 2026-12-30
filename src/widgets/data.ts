import type { ArrData } from "./arr/schema.ts";
import type { CalendarData } from "./calendar/schema.ts";
import type { GithubData } from "./github/schema.ts";
import type { HabitsData } from "./habits/schema.ts";
import type { HomebridgeData } from "./homebridge/schema.ts";
import type { HomelabData } from "./homelab/schema.ts";
import type { JournalData } from "./journal/schema.ts";
import type { LunchData } from "./lunchspecial/schema.ts";
import type { NewsData } from "./news/schema.ts";
import type { PiholeData } from "./pihole/schema.ts";
import type { ProtectData } from "./protect/schema.ts";
import type { ProxmoxData } from "./proxmox/schema.ts";
import type { QbittorrentData } from "./qbittorrent/schema.ts";
import type { WidgetOf, WidgetType } from "./schemas.ts";
import type { SportsData } from "./sports/schema.ts";
import type { StocksData } from "./stocks/schema.ts";
import type { TautulliData } from "./tautulli/schema.ts";
import type { WeatherData } from "./weather/location.ts";

// What each widget's provider gives its view, so the two agree or do not
// compile. A type that fetches nothing has no line here.
type WidgetData = {
  arr: ArrData;
  calendar: CalendarData;
  clock: WeatherData;
  github: GithubData;
  habits: HabitsData;
  homebridge: HomebridgeData;
  homelab: HomelabData;
  journal: JournalData;
  lunchspecial: LunchData;
  news: NewsData;
  pihole: PiholeData;
  protect: ProtectData;
  proxmox: ProxmoxData;
  qbittorrent: QbittorrentData;
  sports: SportsData;
  stocks: StocksData;
  tautulli: TautulliData;
  weather: WeatherData;
};

export type DataOf<T extends WidgetType> = T extends keyof WidgetData ? WidgetData[T] : undefined;

// The same, by the widget rather than its type.
export type DataFor<W> = { [T in WidgetType]: W extends WidgetOf<T> ? DataOf<T> : never }[WidgetType];
