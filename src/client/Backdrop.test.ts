import { describe, expect, it } from "vitest";
import { nextPhoto, sourceOf, type Background } from "./Backdrop.tsx";

describe("nextPhoto", () => {
  it("starts at the first photo and steps through the list, wrapping at the end", () => {
    expect(nextPhoto(["a", "b", "c"], null)).toBe("a");
    expect(nextPhoto(["a", "b", "c"], "a")).toBe("b");
    expect(nextPhoto(["a", "b", "c"], "c")).toBe("a");
  });

  it("takes in a photo added since the last change, in name order", () => {
    expect(nextPhoto(["a", "b", "bb", "c"], "b")).toBe("bb");
  });

  it("starts over when the photo on screen was removed, and shows nothing for an empty folder", () => {
    expect(nextPhoto(["a", "c"], "b")).toBe("a");
    expect(nextPhoto([], "a")).toBeNull();
  });
});

describe("sourceOf", () => {
  const base: Background = { wallpapers: [], every: 60, blur: 0, dim: 0 };
  const dunes = { name: "Dunes", light: "https://e.com/day.jpg", dark: "https://e.com/night.jpg" };

  it("shows a pair's light version in the light theme and its dark one in the dark", () => {
    const background = { ...base, wallpapers: [dunes], wallpaper: "Dunes" };
    expect(sourceOf(background, false)).toEqual({ key: "Dunes", image: dunes.light, hasDark: true });
    expect(sourceOf(background, true)).toEqual({ key: "Dunes", image: dunes.dark, hasDark: true });
  });

  it("falls back to the light version, marked for dimming, when a pair has no dark one", () => {
    const background = { ...base, wallpapers: [{ name: "Fog", light: "https://e.com/fog.jpg" }], wallpaper: "Fog" };
    expect(sourceOf(background, true)).toEqual({ key: "Fog", image: "https://e.com/fog.jpg", hasDark: false });
  });

  it("keeps the old order with nothing chosen: a folder, then an image, then the valley", () => {
    expect(sourceOf({ ...base, folder: "photos", image: "https://e.com/a.jpg" }, false).key).toBe("folder");
    expect(sourceOf({ ...base, image: "https://e.com/a.jpg" }, false).key).toBe("image");
    expect(sourceOf(undefined, true)).toEqual({ key: "valley", hasDark: true });
  });

  it("shows the valley when chosen over a folder, and falls back when the chosen pair is gone", () => {
    expect(sourceOf({ ...base, folder: "photos", wallpaper: "valley" }, false).key).toBe("valley");
    expect(sourceOf({ ...base, folder: "photos", wallpaper: "Dunes" }, false).key).toBe("folder");
  });
});
