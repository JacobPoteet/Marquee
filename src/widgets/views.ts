import type { ComponentType } from "react";
import type { WidgetState } from "./provider.ts";
import type { Widget, WidgetOf, WidgetType } from "./schemas.ts";
import type { EditApi } from "../client/useEdit.ts";
import { Arr } from "./arr/View.tsx";
import { Bookmarks } from "./bookmarks/View.tsx";
import { Calendar, CalendarSummary } from "./calendar/View.tsx";
import { Clock } from "./clock/View.tsx";
import { Homebridge, HomebridgeSummary } from "./homebridge/View.tsx";
import { Protect, ProtectSummary } from "./protect/View.tsx";
import { Homelab, HomelabSummary } from "./homelab/View.tsx";
import { News } from "./news/View.tsx";
import { Search } from "./search/View.tsx";
import { Pihole } from "./pihole/View.tsx";
import { Proxmox, ProxmoxSummary } from "./proxmox/View.tsx";
import { Qbittorrent } from "./qbittorrent/View.tsx";
import { Sports, SportsAside, SportsEditor } from "./sports/View.tsx";
import { Stocks, StocksAside, StocksEditor } from "./stocks/View.tsx";
import { Tautulli, TautulliSummary } from "./tautulli/View.tsx";
import { Weather } from "./weather/View.tsx";

// What every widget view receives. `state` is present only for widgets with a
// provider; the tile frame already handles its loading and error states, so
// a view sees `state.data` once there is some.
export type ViewProps<T extends WidgetType> = {
  widget: WidgetOf<T>;
  state: WidgetState | undefined;
  title: string;
  page: number;
  index: number;
  // Every widget on the same page, for a view that works across them, such
  // as search finding bookmarks.
  widgets: readonly Widget[];
  edit: EditApi;
};

export type View<T extends WidgetType> = {
  component: ComponentType<ViewProps<T>>;
  // A view that draws its own heading, such as bookmarks, whose name doubles
  // as its edit button.
  ownsTitle?: boolean;
  title?: string;
  // A short status the frame shows beside the tile's name once there is data,
  // such as "All 11 up".
  aside?: ComponentType<ViewProps<T>>;
  // Drawn over the tile whatever its state, such as an editor sheet that has
  // to stay open while the tile reloads after each change.
  overlay?: ComponentType<ViewProps<T>>;
  // A view that draws whatever its state, such as the clock, whose time must
  // show while its weather loads or fails. The frame adds no loading, stale
  // or error state to it.
  ownsState?: boolean;
};

// Client side: the view for every widget type.
export const views: { [T in WidgetType]: View<T> } = {
  clock: { component: Clock, ownsState: true },
  bookmarks: { component: Bookmarks, ownsTitle: true, title: "Bookmarks" },
  homelab: { component: Homelab, aside: HomelabSummary, title: "Homelab" },
  arr: { component: Arr, title: "Library" },
  qbittorrent: { component: Qbittorrent, title: "Downloads" },
  tautulli: { component: Tautulli, aside: TautulliSummary, title: "Plex" },
  pihole: { component: Pihole, title: "Pi-hole" },
  proxmox: { component: Proxmox, aside: ProxmoxSummary, title: "Proxmox" },
  weather: { component: Weather },
  stocks: { component: Stocks, aside: StocksAside, overlay: StocksEditor, title: "Markets" },
  news: { component: News, title: "News" },
  search: { component: Search },
  homebridge: { component: Homebridge, aside: HomebridgeSummary, title: "Home" },
  protect: { component: Protect, aside: ProtectSummary, title: "Cameras" },
  sports: { component: Sports, aside: SportsAside, overlay: SportsEditor, title: "Scores" },
  calendar: { component: Calendar, aside: CalendarSummary, title: "Calendar" },
};
