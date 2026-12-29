import { describe, expect, it } from "vitest";
import { falloff, sunAt } from "./sun.ts";

describe("sunAt", () => {
  it("rises on the left, stands at noon halfway and sets on the right", () => {
    expect(sunAt(0)).toMatchObject({ x: 80, height: 0 });
    expect(sunAt(0.5).x).toBeCloseTo(500, 0);
    expect(sunAt(0.5).height).toBeCloseTo(1, 4);
    expect(sunAt(1).x).toBeCloseTo(920, 5);
    expect(sunAt(1).height).toBeCloseTo(0, 5);
  });

  it("is red on the horizon and pale at noon, and the evening mirrors the morning", () => {
    expect(sunAt(0).bottom).toBe("rgb(232 98 58)");
    expect(sunAt(0.5).bottom).toBe("rgb(255 232 190)");
    expect(sunAt(0.8).glow).toBe(sunAt(0.2).glow);
  });

  it("holds still past either end", () => {
    expect(sunAt(-1)).toEqual(sunAt(0));
    expect(sunAt(2)).toEqual(sunAt(1));
  });
});

describe("falloff", () => {
  it("only ever thins out, down to nothing", () => {
    const stops = falloff(0.5);
    expect(stops[0]).toEqual({ offset: 0, opacity: 0.5 });
    expect(stops.at(-1)).toEqual({ offset: 1, opacity: 0 });
    for (let i = 1; i < stops.length; i++) expect(stops[i]!.opacity).toBeLessThan(stops[i - 1]!.opacity);
  });
});
