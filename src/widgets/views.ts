import type { ComponentType } from "react";
import type { WidgetState } from "./provider.ts";
import type { WidgetOf, WidgetType } from "./schemas.ts";
import type { EditApi } from "../client/useEdit.ts";
import { Bookmarks } from "./bookmarks/View.tsx";
import { Clock } from "./clock/View.tsx";

// What every widget view receives. `state` is present only for widgets with a
// provider; the tile frame already handles its loading and error states, so
// a view sees `state.data` once there is some.
export type ViewProps<T extends WidgetType> = {
  widget: WidgetOf<T>;
  state: WidgetState | undefined;
  title: string;
  page: number;
  index: number;
  edit: EditApi;
};

export type View<T extends WidgetType> = {
  component: ComponentType<ViewProps<T>>;
  // A view that draws its own heading, such as bookmarks, whose name doubles
  // as its edit button.
  ownsTitle?: boolean;
  title?: string;
};

// Client side: the view for every widget type.
export const views: { [T in WidgetType]: View<T> } = {
  clock: { component: Clock },
  bookmarks: { component: Bookmarks, ownsTitle: true, title: "Bookmarks" },
};
