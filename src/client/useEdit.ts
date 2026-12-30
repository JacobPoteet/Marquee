import { useCallback, useEffect, useState } from "react";
import type { ListOp } from "../widgets/EditList.tsx";
import type { DailySettings } from "../shared/daily.ts";
import type { WidgetFields, WidgetOp } from "../shared/fields.ts";
import type { Addable, KeyResult, SetupInfo, SetupOp } from "../shared/setup.ts";
import type { HabitOp } from "../widgets/habits/schema.ts";

export type { WidgetFields, WidgetOp } from "../shared/fields.ts";

// Whether this browser may change the wall, and the calls that change it.
// The server keeps the edit code; the browser only holds the cookie it got
// for entering it.

export type BookmarkOp =
  | { op: "add"; group: string; link: { name: string; url: string; abbr?: string; host?: string; icon?: string }; index?: number }
  | { op: "remove"; url: string }
  | { op: "rename"; url: string; name: string }
  | { op: "move"; url: string; group: string; index: number };

export type StockOp = ListOp;
// `symbol` is a team as the config writes it: nfl/PIT.
export type TeamOp = ListOp;

export type WallpaperOp =
  | { op: "theme"; theme: "light" | "dark" | "auto" }
  | { op: "choose"; name: string }
  | { op: "add"; name: string; light: string; dark?: string }
  | { op: "remove"; name: string };

export type Preview = { name: string; icon: string };

export type EditApi = {
  enabled: boolean;
  unlocked: boolean;
  unlock: (code: string, remember: boolean) => Promise<string | null>;
  send: (page: number, widget: number, op: BookmarkOp) => Promise<string | null>;
  sendStock: (page: number, widget: number, op: StockOp) => Promise<string | null>;
  sendTeam: (page: number, widget: number, op: TeamOp) => Promise<string | null>;
  sendWallpaper: (op: WallpaperOp) => Promise<string | null>;
  // The widget menu: a change to one widget on the first page, and every
  // widget's settings form, or null when the server would not say.
  sendWidget: (widget: number, op: WidgetOp) => Promise<string | null>;
  fields: () => Promise<WidgetFields[] | null>;
  preview: (url: string) => Promise<Preview | null>;
  // The daily page: its settings, and the EPUB its passages come from.
  sendDaily: (change: DailySettings) => Promise<string | null>;
  sendBook: (file: File) => Promise<string | null>;
  // A habit ticked, put off or gone out to do. Its tile hears through its
  // own data, since nothing in dashboard.yaml changes.
  sendHabit: (op: HabitOp) => Promise<string | null>;
  // A press on a tile that its provider carries out, such as a merge. The
  // tile hears through its own data here too.
  sendAct: (id: string, name: string) => Promise<string | null>;
  // Setting up: what Marquee has, lacks and did not understand, an answer to
  // what it asked, a key, which goes in and never comes back, and the widgets
  // there are to add.
  setup: () => Promise<SetupInfo | null>;
  sendSetup: (op: SetupOp) => Promise<string | null>;
  sendKey: (id: string, value: string, untested: boolean) => Promise<KeyResult>;
  addable: () => Promise<Addable[] | null>;
};

// `changed` runs after every successful edit.
export function useEdit(changed: () => void): EditApi {
  const [status, setStatus] = useState({ enabled: false, unlocked: false });

  useEffect(() => {
    fetch("/api/edit")
      .then((response) => response.json() as Promise<{ enabled: boolean; unlocked: boolean }>)
      .then(setStatus)
      .catch(() => undefined);
  }, []);

  const unlock = useCallback(async (code: string, remember: boolean) => {
    const response = await post("/api/edit/unlock", { code, remember });
    if (response.ok) {
      setStatus({ enabled: true, unlocked: true });
      return null;
    }
    return errorOf(response);
  }, []);

  const settle = useCallback(async (response: Response) => {
    if (response.ok) {
      changed();
      return null;
    }
    if (response.status === 401) setStatus((current) => ({ ...current, unlocked: false }));
    return errorOf(response);
  }, [changed]);
  const change = useCallback(async (url: string, body: unknown) => settle(await post(url, body)), [settle]);

  const send = useCallback((page: number, widget: number, op: BookmarkOp) => change("/api/bookmarks", { page, widget, op }), [change]);
  const sendStock = useCallback((page: number, widget: number, op: StockOp) => change("/api/stocks", { page, widget, op }), [change]);
  const sendTeam = useCallback((page: number, widget: number, op: TeamOp) => change("/api/sports", { page, widget, op }), [change]);
  const sendWallpaper = useCallback((op: WallpaperOp) => change("/api/wallpapers", op), [change]);
  const sendWidget = useCallback((widget: number, op: WidgetOp) => change("/api/widgets", { page: 0, widget, op }), [change]);

  const read = useCallback(async <T,>(url: string): Promise<T | null> => {
    const response = await fetch(url).catch(() => null);
    if (response?.status === 401) setStatus((current) => ({ ...current, unlocked: false }));
    return response?.ok ? ((await response.json()) as T) : null;
  }, []);
  const fields = useCallback(() => read<WidgetFields[]>("/api/widgets/fields"), [read]);
  const setup = useCallback(() => read<SetupInfo>("/api/setup"), [read]);
  const addable = useCallback(() => read<Addable[]>("/api/widgets/addable"), [read]);
  const sendSetup = useCallback((op: SetupOp) => change("/api/setup", op), [change]);
  const sendKey = useCallback(
    async (id: string, value: string, untested: boolean): Promise<KeyResult> => {
      try {
        const response = await post("/api/setup/key", { id, value, untested });
        const body = (await response.json().catch(() => null)) as { error?: string; tested?: boolean } | null;
        if (response.ok) {
          changed();
          return { ok: true, tested: body?.tested ?? false };
        }
        if (response.status === 401) setStatus((current) => ({ ...current, unlocked: false }));
        return { ok: false, error: body?.error ?? `The server answered ${response.status}`, tested: body?.tested ?? false };
      } catch {
        return { ok: false, error: "That did not reach Marquee", tested: false };
      }
    },
    [changed],
  );

  const preview = useCallback(async (url: string) => {
    const response = await post("/api/bookmarks/preview", { url });
    return response.ok ? ((await response.json()) as Preview) : null;
  }, []);

  const sendDaily = useCallback((op: DailySettings) => change("/api/daily", op), [change]);
  const sendBook = useCallback(
    async (file: File) => {
      try {
        return await settle(await fetch("/api/daily/book", { method: "POST", headers: { "content-type": "application/epub+zip" }, body: file }));
      } catch {
        return "The book did not reach Marquee";
      }
    },
    [settle],
  );

  // A change the tiles hear about through their own data.
  const tell = useCallback(async (url: string, body: unknown) => {
    try {
      const response = await post(url, body);
      if (response.ok) return null;
      if (response.status === 401) setStatus((current) => ({ ...current, unlocked: false }));
      return await errorOf(response);
    } catch {
      return "That did not reach Marquee";
    }
  }, []);
  const sendHabit = useCallback((op: HabitOp) => tell("/api/habits", op), [tell]);
  const sendAct = useCallback((id: string, name: string) => tell("/api/widgets/act", { id, name }), [tell]);

  return { ...status, unlock, send, sendStock, sendTeam, sendWallpaper, sendWidget, fields, preview, sendDaily, sendBook, sendHabit, sendAct, setup, sendSetup, sendKey, addable };
}

function post(url: string, body: unknown): Promise<Response> {
  return fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}

async function errorOf(response: Response): Promise<string> {
  const body = (await response.json().catch(() => null)) as { error?: string } | null;
  return body?.error ?? `The server answered ${response.status}`;
}
