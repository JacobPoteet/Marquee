import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { configSchema } from "../shared/schema.ts";
import { addFolderWallpaper, applyWallpaperEdit, wallpaperEdit, type WallpaperEdit } from "./wallpapers.ts";

const file = `# My wall
title: Home
tiles: ivory

background:
  # Soften a busy photo.
  blur: 0
  dim: 0

pages:
  - name: Home
    widgets:
      - type: clock
`;

const run = (edit: WallpaperEdit, text = file): string => {
  const result = applyWallpaperEdit(text, edit);
  if (!result.ok) throw new Error(result.error);
  return result.text;
};

const read = (text: string) => configSchema.parse(parse(text));

const dunes: WallpaperEdit = { op: "add", name: "Dunes", light: "https://example.com/dunes-day.jpg", dark: "https://example.com/dunes-night.jpg" };

describe("applyWallpaperEdit", () => {
  it("adds a pair, shows it, and keeps the comments", () => {
    const text = run(dunes);
    const config = read(text);
    expect(config.background?.wallpapers).toEqual([{ name: "Dunes", light: "https://example.com/dunes-day.jpg", dark: "https://example.com/dunes-night.jpg" }]);
    expect(config.background?.wallpaper).toBe("Dunes");
    expect(text).toContain("# My wall");
    expect(text).toContain("# Soften a busy photo.");
  });

  it("adds a pair with only a light version", () => {
    const config = read(run({ op: "add", name: "Fog", light: "https://example.com/fog.jpg" }));
    expect(config.background?.wallpapers[0]).toEqual({ name: "Fog", light: "https://example.com/fog.jpg" });
  });

  it("makes a background map when the file has none, or only comments under it", () => {
    const bare = "pages:\n  - name: Home\n    widgets: []\n";
    expect(read(run(dunes, bare)).background?.wallpaper).toBe("Dunes");
    const empty = "background:\n  # folder: photos\npages:\n  - name: Home\n    widgets: []\n";
    expect(read(run(dunes, empty)).background?.wallpapers).toHaveLength(1);
  });

  it("refuses a second pair with the same name, and the built-in names", () => {
    expect(applyWallpaperEdit(run(dunes), dunes)).toEqual({ ok: false, error: "A wallpaper is already called Dunes" });
    expect(applyWallpaperEdit(file, { ...dunes, name: "Valley" }).ok).toBe(false);
  });

  it("chooses a pair or a built-in, and refuses a name it does not know", () => {
    const text = run(dunes);
    expect(read(run({ op: "choose", name: "valley" }, text)).background?.wallpaper).toBe("valley");
    expect(read(run({ op: "choose", name: "Dunes" }, text)).background?.wallpaper).toBe("Dunes");
    expect(applyWallpaperEdit(text, { op: "choose", name: "Sea" })).toEqual({ ok: false, error: "No wallpaper is called Sea" });
  });

  it("removes a pair, and hands the screen back when it was the one shown", () => {
    const config = read(run({ op: "remove", name: "Dunes" }, run(dunes)));
    expect(config.background?.wallpapers).toEqual([]);
    expect(config.background?.wallpaper).toBeUndefined();
  });

  it("sets the theme", () => {
    expect(read(run({ op: "theme", theme: "auto" })).theme).toBe("auto");
    expect(read(file).theme).toBe("light");
  });

  it("takes only web addresses", () => {
    expect(wallpaperEdit.safeParse({ ...dunes, light: "file:///etc/passwd" }).success).toBe(false);
    expect(wallpaperEdit.safeParse({ ...dunes, dark: "javascript:alert(1)" }).success).toBe(false);
  });

  it("adds a folder wallpaper from the importer, keeping a commented-out background's comments", () => {
    const empty = "background:\n  # folder: photos\npages:\n  - name: Home\n    widgets: []\n";
    const result = addFolderWallpaper(empty, "Fuji", "wallpapers/fuji");
    if (!result.ok) throw new Error(result.error);
    expect(result.text).toContain("# folder: photos");
    expect(read(result.text).background?.wallpapers).toEqual([{ name: "Fuji", folder: "wallpapers/fuji" }]);
    expect(read(result.text).background?.wallpaper).toBe("Fuji");
  });

  it("refuses a folder from the browser", () => {
    expect(wallpaperEdit.safeParse({ op: "add", name: "Sneaky", light: "https://e.com/a.jpg", folder: "../../" }).data).not.toHaveProperty("folder");
  });
});
