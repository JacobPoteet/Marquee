import { describe, expect, it } from "vitest";
import { dailySchema } from "../shared/daily.ts";
import { readFileSync } from "node:fs";
import { yamlProblem, parseConfig, substituteEnv } from "./config.ts";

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

  it("accepts the example's daily page once it is turned on, and shows its defaults", () => {
    const text = readFileSync(new URL("../../config.example/dashboard.yaml", import.meta.url), "utf8").split(/\r?\n/);
    const start = text.indexOf("# daily:");
    for (let i = start; text[i]!.startsWith("# "); i++) text[i] = text[i]!.slice(2);
    const result = parseConfig(text.join("\n"), {});
    if (!result.ok) throw new Error(result.errors.join("; "));
    expect(result.config.daily).toEqual({ ...dailySchema.parse({}), book: "books/readings.epub" });
  });

  it("accepts the example config", () => {
    const text = readFileSync(new URL("../../config.example/dashboard.yaml", import.meta.url), "utf8");
    const result = parseConfig(text, {});
    expect(result).toMatchObject({ ok: true });
  });
});

describe("what screens see", () => {
  it("reports broken YAML by line and column without quoting the line", () => {
    const result = parseConfig("pages:\n  - name: Home\n    widgets: [{ type: qbittorrent, clients: [{ url: http://x, password: hunter2 }}]\n", {});
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatch(/^YAML: .*line 3, column \d+$/);
    expect(result.errors[0]).not.toContain("hunter2");
  });

  it("drops a quoted token from a YAML message", () => {
    expect(yamlProblem('Unexpected flow-map-end token in YAML stream: "}hunter2" at line 1, column 4:\n\nx: }hunter2\n   ^\n')).toBe(
      "Unexpected flow-map-end token in YAML stream at line 1, column 4",
    );
  });

  it("strips a ${NAME} inside a list of strings, even one a schema turns into an object", () => {
    const result = parseConfig(
      `pages: [{ name: Home, widgets: [{ type: news, feeds: ["https://host/rss?token=\${TOKEN}", "https://open.example/rss"] }, { type: stocks, symbols: ["\${SYM}", MSFT] }] }]`,
      { TOKEN: "s3cret", SYM: "AAPL" },
    );
    if (!result.ok) throw new Error(result.errors.join("; "));
    const client = JSON.stringify(result.clientConfig);
    expect(client).not.toContain("s3cret");
    expect(client).not.toContain("AAPL");
    expect(client).toContain("https://open.example/rss");
    expect(client).toContain("MSFT");
    // The server still has the real values.
    expect(JSON.stringify(result.config)).toContain("token=s3cret");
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
