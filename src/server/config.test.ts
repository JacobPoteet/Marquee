import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { parseConfig, substituteEnv } from "./config.ts";

const minimal = `
pages:
  - name: Home
    widgets:
      - type: clock
`;

describe("parseConfig", () => {
  it("fills defaults for a minimal file", () => {
    const result = parseConfig(minimal, {});
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.config.title).toBe("Marquee");
    expect(result.config.tiles).toBe("ivory");
    expect(result.config.pages[0]?.widgets[0]).toMatchObject({ type: "clock", size: "large", format: "12h" });
  });

  it("names the path of a bad field", () => {
    const result = parseConfig(minimal.replace("type: clock", "type: clock\n        size: huge"), {});
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]).toMatch(/^pages\.0\.widgets\.0\.size:/);
  });

  it("rejects an unknown widget type", () => {
    const result = parseConfig(minimal.replace("clock", "toaster"), {});
    expect(result.ok).toBe(false);
  });

  it("reports broken YAML instead of throwing", () => {
    const result = parseConfig("pages: [", {});
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]).toMatch(/^YAML:/);
  });

  it("fails on a missing environment variable", () => {
    const text = `title: \${DASH_TITLE}\n${minimal}`;
    expect(parseConfig(text, { DASH_TITLE: "Office" })).toMatchObject({ ok: true, config: { title: "Office" } });
    const result = parseConfig(text, {});
    expect(result).toEqual({ ok: false, errors: ["${DASH_TITLE} is not set in the environment or .env"] });
  });

  it("accepts the example config", () => {
    const text = readFileSync(new URL("../../config.example/dashboard.yaml", import.meta.url), "utf8");
    const result = parseConfig(text, {});
    expect(result).toMatchObject({ ok: true });
  });
});

describe("substituteEnv", () => {
  it("walks nested arrays and objects and leaves other values alone", () => {
    const missing = new Set<string>();
    const out = substituteEnv({ a: ["x-${K}", 3, true, null], b: { c: "${K}" } }, { K: "v" }, missing);
    expect(out).toEqual({ a: ["x-v", 3, true, null], b: { c: "v" } });
    expect(missing.size).toBe(0);
  });
});
