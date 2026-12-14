import { describe, expect, it } from "vitest";
import { mix, skyAt } from "./sky.ts";

const at = (h: number, m = 0) => new Date(2026, 11, 14, h, m);

describe("skyAt", () => {
  it("matches a stop exactly on its hour", () => {
    expect(skyAt(at(11))).toMatchObject({ top: "#79bfcf", horizon: "#efe2c2", body: "sun" });
  });

  it("blends between stops", () => {
    expect(skyAt(at(13)).top).toBe(mix("#79bfcf", "#6fb3c6", 0.5));
  });

  it("shows the moon at night and the sun by day", () => {
    expect(skyAt(at(2)).body).toBe("moon");
    expect(skyAt(at(23, 59)).body).toBe("moon");
    expect(skyAt(at(12, 30)).body).toBe("sun");
  });

  it("puts the sun highest at midday and low near sunrise", () => {
    expect(skyAt(at(12, 30)).y).toBeLessThan(20);
    expect(skyAt(at(6, 35)).y).toBeGreaterThan(65);
  });
});

describe("mix", () => {
  it("returns the ends at 0 and 1", () => {
    expect(mix("#000000", "#ffffff", 0)).toBe("#000000");
    expect(mix("#000000", "#ffffff", 1)).toBe("#ffffff");
    expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
  });
});
