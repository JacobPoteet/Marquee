import type { EditApi } from "../../src/client/useEdit.ts";

export type { BookmarkOp, EditApi, Preview, StockOp, TeamOp, WallpaperOp, WidgetFields, WidgetOp } from "../../src/client/useEdit.ts";

// Stands in for src/client/useEdit.ts in the demo build. The demo wall is
// read-only, as a real one is until you set MARQUEE_EDIT_CODE.
const readOnly: EditApi = {
  enabled: false,
  unlocked: false,
  unlock: async () => "The demo wall is read-only",
  send: async () => "The demo wall is read-only",
  sendStock: async () => "The demo wall is read-only",
  sendTeam: async () => "The demo wall is read-only",
  sendWallpaper: async () => "The demo wall is read-only",
  sendWidget: async () => "The demo wall is read-only",
  fields: async () => null,
  preview: async () => null,
  sendDaily: async () => "The demo wall is read-only",
  sendBook: async () => "The demo wall is read-only",
  sendHabit: async () => "The demo wall is read-only",
  sendAct: async () => "The demo wall is read-only",
  setup: async () => null,
  sendSetup: async () => "The demo wall is read-only",
  sendKey: async () => ({ ok: false, error: "The demo wall is read-only", tested: false }),
  addable: async () => null,
};

export function useEdit(): EditApi {
  return readOnly;
}
