import { isMap, isScalar, isSeq, parseDocument, type Document, type YAMLMap, type YAMLSeq } from "yaml";
import { z } from "zod";
import type { EditResult } from "../widgets/bookmarks/edit.ts";

// Edits from the wallpaper sheet: the theme, the wallpaper on screen, and the
// list of light and dark pairs. Applied to the text of dashboard.yaml through
// the yaml library's document model, so comments and key order survive.

// `valley`, `folder` and `image` name the built-in choices, so no pair may take them.
export const BUILT_IN = ["valley", "folder", "image"] as const;

const link = z.url({ protocol: /^https?$/, error: "A wallpaper is a web address starting http:// or https://" });

export const wallpaperEdit = z.discriminatedUnion("op", [
  z.object({ op: z.literal("theme"), theme: z.enum(["light", "dark", "auto"]) }),
  z.object({ op: z.literal("choose"), name: z.string().min(1).max(80) }),
  z.object({
    op: z.literal("add"),
    name: z.string().trim().min(1, "Give the wallpaper a name").max(80),
    light: link,
    dark: link.optional(),
  }),
  z.object({ op: z.literal("remove"), name: z.string().min(1).max(80) }),
]);

export type WallpaperEdit = z.infer<typeof wallpaperEdit>;

export function applyWallpaperEdit(text: string, edit: WallpaperEdit): EditResult {
  const doc = parseDocument(text);
  if (doc.errors.length > 0) return { ok: false, error: "dashboard.yaml has a YAML error; fix it by hand first" };
  // `background:` with every key commented out is null; give it a map.
  const background: unknown = doc.get("background", true);
  if (background !== undefined && !isMap(background)) {
    if (!isScalar(background) || background.value !== null) return { ok: false, error: "Edit background in dashboard.yaml" };
    const map = doc.createNode({});
    // Its comments move onto the new map, so a commented `# folder: photos` stays.
    map.commentBefore = background.commentBefore;
    map.comment = background.comment;
    doc.set("background", map);
  }

  switch (edit.op) {
    case "theme":
      doc.set("theme", edit.theme);
      break;
    case "choose": {
      const known = (BUILT_IN as readonly string[]).includes(edit.name) || indexOf(pairs(doc), edit.name) >= 0;
      if (!known) return { ok: false, error: `No wallpaper is called ${edit.name}` };
      doc.setIn(["background", "wallpaper"], edit.name);
      break;
    }
    case "add": {
      if ((BUILT_IN as readonly string[]).includes(edit.name.toLowerCase())) return { ok: false, error: `${edit.name} is a built-in name; pick another` };
      const list = pairs(doc) ?? newList(doc);
      if (!list) return { ok: false, error: "Edit background.wallpapers in dashboard.yaml" };
      if (indexOf(list, edit.name) >= 0) return { ok: false, error: `A wallpaper is already called ${edit.name}` };
      const pair: Record<string, string> = { name: edit.name, light: edit.light };
      if (edit.dark) pair.dark = edit.dark;
      list.items.push(doc.createNode(pair));
      // A wallpaper just added is the one you want to see.
      doc.setIn(["background", "wallpaper"], edit.name);
      break;
    }
    case "remove": {
      const list = pairs(doc);
      const at = list ? indexOf(list, edit.name) : -1;
      if (!list || at < 0) return { ok: false, error: `No wallpaper is called ${edit.name}` };
      list.items.splice(at, 1);
      // Removing the one on screen hands the screen back to the default.
      if (doc.getIn(["background", "wallpaper"]) === edit.name) doc.deleteIn(["background", "wallpaper"]);
      break;
    }
  }
  return { ok: true, text: doc.toString({ lineWidth: 0 }) };
}

function pairs(doc: Document): YAMLSeq | null {
  const list: unknown = doc.getIn(["background", "wallpapers"], true);
  return isSeq(list) ? list : null;
}

// A fresh `wallpapers:` list under `background:`, made when the first pair
// is added. Null when something other than a list already sits there.
function newList(doc: Document): YAMLSeq | null {
  if (doc.hasIn(["background", "wallpapers"])) return null;
  doc.setIn(["background", "wallpapers"], doc.createNode([]));
  return pairs(doc);
}

function indexOf(list: YAMLSeq | null, name: string): number {
  if (!list) return -1;
  return list.items.findIndex((item) => isMap(item) && (item as YAMLMap).get("name") === name);
}
