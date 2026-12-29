import { describe, expect, it, vi } from "vitest";
import { dailySchema } from "../shared/daily.ts";
import { readFileSync } from "node:fs";
import { yamlProblem, parseConfig, readConfig, substituteEnv } from "./config.ts";
import { ConfigStore } from "./store.ts";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const minimal = `
pages:
  - name: Home
    widgets:
      - type: clock
`;

// A file that asks for more than this version has, or is missing something.
function read(text: string, env: Record<string, string> = {}) {
  const reading = readConfig(text, env);
  if (!reading.ok) throw new Error(reading.errors.join("; "));
  return { ...reading, widgets: reading.config.pages[0]!.widgets, notes: reading.problems.map((problem) => problem.note) };
}

describe("readConfig", () => {
  it("keeps a widget no version has in its place, off the wall, and runs the rest", () => {
    const { widgets, notes } = read(`pages: [{ name: Home, widgets: [{ type: clock }, { type: toaster, api_key: abc123 }, { type: search }] }]`);
    expect(widgets.map((widget) => widget.type)).toEqual(["clock", "unready", "search"]);
    expect(widgets[1]).toMatchObject({ of: "toaster", why: "unknown", show: "off", given: {} });
    expect(notes).toEqual(["This version of Marquee has no widget called \u201ctoaster\u201d. It may need a newer one."]);
    expect(JSON.stringify([widgets, notes])).not.toContain("abc123");
  });

  it("names each widget by its page and type, whatever sits before it", () => {
    const ids = (...widgets: string[]) => read(`pages: [{ name: Home, widgets: [${widgets.map((widget) => `{ type: ${widget} }`).join(", ")}] }, { name: Two, widgets: [{ type: clock }] }]`).config.pages.map((page) => page.widgets.map((widget) => widget.id));
    expect(ids("clock", "search", "clock")).toEqual([["0.clock", "0.search", "0.clock-2"], ["1.clock"]]);
    expect(ids("search", "clock", "github", "clock")).toEqual([["0.search", "0.clock", "0.github", "0.clock-2"], ["1.clock"]]);
    // Two names no version has never share one, whatever is in them.
    expect(ids('"clock-2"', "clock", "clock", '"a/b?"', '"a b "')[0]).toEqual(["0.clock-2", "0.clock", "0.clock-3", "0.a-b-", "0.a-b--2"]);
  });

  it("guesses at a slip of the hand", () => {
    expect(read(`pages: [{ name: Home, widgets: [{ type: tautuli }, { type: clock, sise: large }] }]`).notes).toEqual([expect.stringContaining("Did you mean tautulli?"), expect.stringContaining("Did you mean size?")]);
  });

  it("falls back to a setting's default when it cannot use the value", () => {
    const { widgets, config, notes } = read(minimal.replace("type: clock", "type: clock\n        size: huge\n        format: 24h") + "theme: sepia\ndirector: { gap: soon, idle: 5 }\n");
    expect(widgets[0]).toMatchObject({ type: "clock", size: "large", format: "24h" });
    expect(config).toMatchObject({ theme: "light", director: { gap: 20, idle: 5 } });
    expect(notes).toHaveLength(3);
  });

  it("holds a widget back for its key alone, and keeps its settings for the form", () => {
    const { widgets, clientConfig, problems } = read(`pages: [{ name: Home, widgets: [{ type: github, size: wide, hide: [private], token: "\${GITHUB_TOKEN}" }, { type: clock }] }]`);
    expect(widgets[0]).toMatchObject({ type: "unready", of: "github", why: "keys", text: "Needs your GitHub token", size: "wide", show: "always", given: { hide: ["private"], stale_days: 14 } });
    expect(widgets[1]).toMatchObject({ type: "clock" });
    expect(problems.map((problem) => problem.kind)).toEqual(["key"]);
    expect(clientConfig.pages[0]!.widgets[0]).toEqual(widgets[0]);
  });

  it("asks for the key of one part of a widget, rather than drop the part", () => {
    const { widgets, problems } = read(`pages: [{ name: Home, widgets: [{ type: arr, sonarr: { url: "http://s.lan" }, radarr: { url: "http://r.lan", key: r } }] }]`);
    expect(widgets[0]).toMatchObject({ why: "keys", text: "Needs your Sonarr API key" });
    expect(problems.map((problem) => problem.kind)).toEqual(["key"]);
  });

  it("treats a key left out, or blank in .env, as one still to come", () => {
    const text = (key: string) => `pages: [{ name: Home, widgets: [{ type: tautulli, url: "http://t.lan"${key} }] }]`;
    expect(read(text("")).widgets[0]).toMatchObject({ why: "keys", text: "Needs your Tautulli API key" });
    expect(read(text(', key: "${K}"'), { K: "" }).widgets[0]).toMatchObject({ why: "keys", text: "Needs your Tautulli API key" });
  });

  it("never sends a secret to a screen from a widget that cannot run", () => {
    const { widgets, clientConfig } = read(`pages: [{ name: Home, widgets: [{ type: arr, days: 99, sonarr: { url: "http://s.lan", key: plain-secret, kee: typo-secret }, radarr: { url: "http://r.lan", key: "\${R}" } }, { type: qbittorrent, clients: [{ url: nonsense, username: admin-secret, password: "\${QB}" }] }] }]`, { QB: "env-secret" });
    expect(widgets.map((widget) => widget.type)).toEqual(["unready", "unready"]);
    const sent = JSON.stringify(clientConfig);
    for (const secret of ["plain-secret", "typo-secret", "admin-secret", "env-secret"]) expect(sent).not.toContain(secret);
  });

  it("says what is wrong with a setting that has no default", () => {
    expect(read(`pages: [{ name: Home, widgets: [{ type: pihole }, { type: pihole, url: nope }] }]`).widgets).toMatchObject([
      { why: "value", text: "Needs its address" },
      { why: "value", text: "url: Invalid URL" },
    ]);
  });

  it("gives up only on a file that is no dashboard", () => {
    for (const text of ["pages: [", "", "title: Mine", "pages: []", "pages: [3]"]) expect(readConfig(text, {}).ok, text).toBe(false);
  });
});

describe("ConfigStore", () => {
  const start = async (text: string, dir = mkdtempSync(join(tmpdir(), "marquee-store-"))) => {
    writeFileSync(join(dir, "dashboard.yaml"), text);
    const store = new ConfigStore(join(dir, "dashboard.yaml"), {}, { keep: true });
    await store.reload();
    return { store, dir };
  };

  it("starts on the last good file while this one is broken", async () => {
    const { dir } = await start(minimal);
    const { store } = await start("pages: [", dir);
    expect(store.state.config?.pages[0]?.name).toBe("Home");
    expect(store.state.errors[0]).toMatch(/^YAML:/);
  });

  it("tells screens once about an edit, and still hears a save by hand after it", async () => {
    const dir = mkdtempSync(join(tmpdir(), "marquee-watch-"));
    const path = join(dir, "dashboard.yaml");
    writeFileSync(path, "title: One\npages: [{ name: Home, widgets: [{ type: clock }] }]\n");
    const store = new ConfigStore(path, {});
    await store.reload();
    store.watch();
    let told = 0;
    store.subscribe(() => told++);
    await store.edit((text) => ({ ok: true, text: text.replace("One", "Two") }));
    // Longer than the watch waits before it looks.
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(told).toBe(1);
    writeFileSync(path, readFileSync(path, "utf8").replace("Two", "Three"));
    await vi.waitFor(() => expect(store.config?.title).toBe("Three"), { timeout: 4000 });
    expect(told).toBe(2);
    store.close();
  });

  it("edits a file that has problems, but adds none", async () => {
    const { store } = await start(minimal.replace("- type: clock", "- type: toaster\n      - type: clock"));
    expect(store.problems).toHaveLength(1);
    expect(await store.edit((text) => ({ ok: true, text: text.replace("- type: clock", "- { type: clock, size: wide }") }))).toEqual({ ok: true });
    expect(await store.edit((text) => ({ ok: true, text: text.replace("wide", "huge") }))).toMatchObject({ ok: false, error: expect.stringContaining("Clock: size") });
  });
});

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
