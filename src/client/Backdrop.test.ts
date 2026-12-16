import { describe, expect, it } from "vitest";
import { linkFrames, type Dynamic } from "../shared/wallpaper.ts";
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
  const fuji: Dynamic = {
    frames: [0, 0.25, 0.5, 0.75].map((phase, i) => ({ src: `/f${i}.jpg`, phase })),
    light: 2,
    dark: 0,
  };
  const withDunes = { ...base, wallpapers: [dunes], wallpaper: "Dunes" };
  const linked = { Dunes: linkFrames(dunes)! };

  it("pins a dynamic wallpaper's light or dark frame when the wall does not follow the sun", () => {
    expect(sourceOf(withDunes, false, null, linked)).toEqual({ key: "Dunes", image: dunes.light, dimmed: false });
    expect(sourceOf(withDunes, true, null, linked)).toEqual({ key: "Dunes", image: dunes.dark, dimmed: false });
    const withFuji = { ...base, wallpapers: [{ name: "Fuji", folder: "wallpapers/fuji" }], wallpaper: "Fuji" };
    expect(sourceOf(withFuji, true, null, { Fuji: fuji }).image).toBe("/f0.jpg");
    expect(sourceOf(withFuji, false, null, { Fuji: fuji }).image).toBe("/f2.jpg");
  });

  it("walks the frames with the sun", () => {
    const withFuji = { ...base, wallpapers: [{ name: "Fuji", folder: "wallpapers/fuji" }], wallpaper: "Fuji" };
    expect(sourceOf(withFuji, false, 0.3, { Fuji: fuji }).image).toBe("/f1.jpg");
    expect(sourceOf(withFuji, true, 0.8, { Fuji: fuji }).image).toBe("/f3.jpg");
    expect(sourceOf(withDunes, true, 0.9, linked).image).toBe(dunes.dark);
    expect(sourceOf(withDunes, false, 0.4, linked).image).toBe(dunes.light);
  });

  it("dims a light link standing in for a missing dark one", () => {
    const fog = { name: "Fog", light: "https://e.com/fog.jpg" };
    const background = { ...base, wallpapers: [fog], wallpaper: "Fog" };
    const frames = { Fog: linkFrames(fog)! };
    expect(sourceOf(background, true, null, frames)).toEqual({ key: "Fog", image: fog.light, dimmed: true });
    expect(sourceOf(background, true, 0.9, frames).dimmed).toBe(true);
    expect(sourceOf(background, false, 0.5, frames).dimmed).toBe(false);
  });

  it("waits for a folder's frames without the valley, and lets the valley stand in once the server has answered without them", () => {
    const background = { ...base, wallpapers: [{ name: "Fuji", folder: "wallpapers/fuji" }], wallpaper: "Fuji" };
    expect(sourceOf(background, false, null, {}, false)).toEqual({ key: "Fuji", dimmed: false, waiting: true });
    expect(sourceOf(background, false, null, {}, true)).toEqual({ key: "Fuji", dimmed: false });
  });

  it("carries the frame's small copy to draw while the frame loads", () => {
    const background = { ...base, wallpapers: [{ name: "Fuji", folder: "wallpapers/fuji" }], wallpaper: "Fuji" };
    const withThumbs: Dynamic = { ...fuji, frames: fuji.frames.map((frame, i) => ({ ...frame, thumb: `/f${i}-thumb.jpg` })) };
    expect(sourceOf(background, false, null, { Fuji: withThumbs })).toEqual({ key: "Fuji", image: "/f2.jpg", thumb: "/f2-thumb.jpg", dimmed: false });
  });

  it("keeps the old order with nothing chosen: a folder, then an image, then the valley", () => {
    expect(sourceOf({ ...base, folder: "photos", image: "https://e.com/a.jpg" }, false, null, {}).key).toBe("folder");
    expect(sourceOf({ ...base, image: "https://e.com/a.jpg" }, false, null, {}).key).toBe("image");
    expect(sourceOf(undefined, true, null, {})).toEqual({ key: "valley", dimmed: false });
  });

  it("shows the valley when chosen over a folder, and falls back when the chosen wallpaper is gone", () => {
    expect(sourceOf({ ...base, folder: "photos", wallpaper: "valley" }, false, null, {}).key).toBe("valley");
    expect(sourceOf({ ...base, folder: "photos", wallpaper: "Dunes" }, false, null, {}).key).toBe("folder");
  });
});
