import { describe, expect, it } from "vitest";
import { DRUM, drumPath } from "./drum.ts";

describe("drumPath", () => {
  it("stays put when nothing changes, ignoring case", () => {
    expect(drumPath("a", "A")).toEqual([]);
  });

  it("turns forward through each character", () => {
    expect(drumPath("A", "D")).toEqual(["B", "C", "D"]);
  });

  it("wraps past the end of the drum", () => {
    const path = drumPath("B", "A", 100);
    expect(path.at(-1)).toBe("A");
    expect(path).toHaveLength(DRUM.length - 1);
  });

  it("samples a long trip down to maxSteps, still ending on the target", () => {
    const path = drumPath(" ", "9", 8);
    expect(path).toHaveLength(8);
    expect(path.at(-1)).toBe("9");
    expect(new Set(path).size).toBe(8);
  });

  it("jumps straight to a character the drum lacks", () => {
    expect(drumPath("A", "é")).toEqual(["É"]);
  });
});
