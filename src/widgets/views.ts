import type { ComponentType } from "react";
import type { DataOf } from "./data.ts";
import type { WidgetState } from "./provider.ts";
import type { Widget, WidgetOf, WidgetType } from "./schemas.ts";
import type { WidgetStates } from "../shared/schema.ts";
import type { EditApi } from "../client/useEdit.ts";
import { Arr } from "./arr/View.tsx";
import { Bookmarks, BookmarksEditor } from "./bookmarks/View.tsx";
import { Calendar, CalendarSummary } from "./calendar/View.tsx";
import { Clock } from "./clock/View.tsx";
import { Github, GithubSummary } from "./github/View.tsx";
import { Habits, HabitsAside } from "./habits/View.tsx";
import { Homebridge, HomebridgeSummary } from "./homebridge/View.tsx";
import { Protect, ProtectSummary } from "./protect/View.tsx";
import { Homelab, HomelabSummary } from "./homelab/View.tsx";
import { Journal, JournalAside } from "./journal/View.tsx";
import { LunchSpecial, LunchSummary } from "./lunchspecial/View.tsx";
import { News } from "./news/View.tsx";
import { Search } from "./search/View.tsx";
import { Pihole } from "./pihole/View.tsx";
import { Proxmox, ProxmoxSummary } from "./proxmox/View.tsx";
import { Qbittorrent } from "./qbittorrent/View.tsx";
import { Sports, SportsAside, SportsTeams } from "./sports/View.tsx";
import { Stocks, StocksAside, StocksSymbols } from "./stocks/View.tsx";
import { Tautulli, TautulliSummary } from "./tautulli/View.tsx";
import { UnreadyTile } from "./UnreadyTile.tsx";
import { Weather } from "./weather/View.tsx";

// What every widget view receives. `state` is present only for widgets with a
// provider; the tile frame already handles its loading and error states, so
// a view sees `state.data` once there is some.
export type ViewProps<T extends WidgetType> = {
  widget: WidgetOf<T>;
  state: WidgetState<DataOf<T>> | undefined;
  title: string;
  page: number;
  index: number;
  // Every widget on the same page, for a view that works across them, such
  // as search finding bookmarks.
  widgets: readonly Widget[];
  // Every widget's state on the page, for a view that shows another's, such
  // as the clock saying the calendar has nothing on.
  states: WidgetStates;
  edit: EditApi;
};

// A widget's own editor, opened from the widget menu as a sheet.
export type EditorProps<T extends WidgetType> = ViewProps<T> & { onClose: () => void };

export type View<T extends WidgetType> = {
  component: ComponentType<ViewProps<T>>;
  title?: string;
  // A short status the frame shows beside the tile's name once there is data,
  // such as "All 11 up".
  aside?: ComponentType<ViewProps<T>>;
  // A view that draws whatever its state, such as the clock, whose time must
  // show while its weather loads or fails. The frame adds no loading, stale
  // or error state to it.
  ownsState?: boolean;
  // The widget's own editor, for a list its settings form cannot hold, which
  // the widget menu opens under this label. Tiles on the wall edit nothing.
  // `key` names the field it edits.
  editor?: { label: string; key: string; component: ComponentType<EditorProps<T>> };
};

// Client side: the view for every widget type.
export const views: { [T in WidgetType]: View<T> } = {
  clock: { component: Clock, ownsState: true },
  bookmarks: { component: Bookmarks, title: "Bookmarks", editor: { label: "Edit bookmarks", key: "groups", component: BookmarksEditor } },
  homelab: { component: Homelab, aside: HomelabSummary, title: "Homelab" },
  arr: { component: Arr, title: "Library" },
  qbittorrent: { component: Qbittorrent, title: "Downloads" },
  tautulli: { component: Tautulli, aside: TautulliSummary, title: "Plex" },
  pihole: { component: Pihole, title: "Pi-hole" },
  proxmox: { component: Proxmox, aside: ProxmoxSummary, title: "Proxmox" },
  weather: { component: Weather },
  stocks: { component: Stocks, aside: StocksAside, title: "Markets", editor: { label: "Edit tickers", key: "symbols", component: StocksSymbols } },
  news: { component: News, title: "News" },
  search: { component: Search },
  homebridge: { component: Homebridge, aside: HomebridgeSummary, title: "Home" },
  protect: { component: Protect, aside: ProtectSummary, title: "Cameras" },
  sports: { component: Sports, aside: SportsAside, title: "Scores", editor: { label: "Edit teams", key: "teams", component: SportsTeams } },
  calendar: { component: Calendar, aside: CalendarSummary, title: "Calendar" },
  github: { component: Github, aside: GithubSummary, title: "GitHub" },
  lunchspecial: { component: LunchSpecial, aside: LunchSummary, title: "Lunch Special" },
  habits: { component: Habits, aside: HabitsAside, title: "Every day" },
  journal: { component: Journal, aside: JournalAside, title: "Journal" },
  unready: { component: UnreadyTile, ownsState: true },
};
