import { describe, expect, it } from "vitest";
import { nextPhoto } from "./Backdrop.tsx";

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
