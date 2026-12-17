import { describe, expect, it } from "vitest";
import { buildLine } from "./WidgetMenu.tsx";

describe("buildLine", () => {
  it("names the version, the build's short hash and when it was built", () => {
    const line = buildLine({ version: "0.2.1", build: "1a2b3c4d5e6f", built: "2026-12-17T19:15:00Z" }, "en-US");
    expect(line).toMatch(/^Marquee 0\.2\.1, build 1a2b3c4d, Dec 17, \d{1,2}:15 [AP]M$/);
  });

  it("says dev build where there is no built client", () => {
    expect(buildLine({ version: "0.2.1", build: null, built: null })).toBe("Marquee 0.2.1, dev build");
  });
});
