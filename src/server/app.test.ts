import type { Hono } from "hono";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { buildId, createApp } from "./app.ts";
import { EditGate } from "./edit-gate.ts";
import { WidgetRuntime } from "./runtime.ts";
import { ConfigStore } from "./store.ts";

const yaml = `pages:
  - name: Home
    widgets:
      - type: bookmarks
        groups:
          - name: Links
            links:
              - { name: GitHub, url: "https://github.com" }
`;

async function setup(gate = new EditGate(undefined)) {
  const dir = mkdtempSync(join(tmpdir(), "marquee-app-"));
  const path = join(dir, "dashboard.yaml");
  writeFileSync(path, yaml);
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Marquee</title>");
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "assets", "index-abc123.js"), "export {};");
  const store = new ConfigStore(path, {});
  await store.reload();
  const app = createApp({ store, gate, runtime: new WidgetRuntime({}), version: "test", clientRoot: dir });
  return { app, store, path };
}

describe("routes", () => {
  it("lets the desktop app's own window edit, and no other device, with no code", async () => {
    const { app } = await setup(new EditGate(undefined, Date.now, { local: true }));
    const from = (remoteAddress: string) => ({ incoming: { socket: { remoteAddress } } });
    const here = await app.request("/api/edit", {}, from("127.0.0.1"));
    expect(await here.json()).toEqual({ enabled: true, unlocked: true });
    const there = await app.request("/api/edit", {}, from("192.168.1.20"));
    expect(await there.json()).toEqual({ enabled: true, unlocked: false });
  });

  it("takes a press on a tile only from a browser that may edit", async () => {
    const press = async (gate: EditGate) => (await (await setup(gate)).app.request("/api/widgets/act", { method: "POST", body: JSON.stringify({ id: "0.github", name: "x" }) })).status;
    expect(await press(new EditGate("correct horse"))).toBe(401);
    expect(await press(EditGate.open())).toBe(409);
  });

  it("turns away a change posted by another website open on this machine", async () => {
    const { app, path } = await setup(new EditGate(undefined, Date.now, { local: true }));
    const env = { incoming: { socket: { remoteAddress: "127.0.0.1" } } };
    const post = (site?: string) =>
      app.request("/api/wallpapers", { method: "POST", headers: { "content-type": "text/plain", ...(site && { "sec-fetch-site": site }) }, body: JSON.stringify({ op: "theme", theme: "dark" }) }, env);
    expect((await post("cross-site")).status).toBe(403);
    expect((await post("same-site")).status).toBe(403);
    expect(readFileSync(path, "utf8")).toBe(yaml);
    expect((await post("same-origin")).status).toBe(200);
    // A script or an old browser sends no such header, and still needs the gate.
    expect((await post()).status).toBe(200);
  });

  it("takes a request under another site's name for a stranger's, even from this machine", async () => {
    const here = { incoming: { socket: { remoteAddress: "127.0.0.1" } } };
    const { app, path, store } = await setup(new EditGate(undefined, Date.now, { local: true }));
    const change = { method: "POST", headers: { "sec-fetch-site": "same-origin" }, body: JSON.stringify({ op: "theme", theme: "dark" }) };
    expect((await app.request("http://evil.example/api/wallpapers", change, here)).status).toBe(401);
    expect(readFileSync(path, "utf8")).toBe(yaml);
    // Opened to the network, anyone may look. Until then, no other name may.
    expect((await app.request("http://evil.example/api/config", {}, here)).status).toBe(200);
    const alone = createApp({ store, gate: new EditGate(undefined, Date.now, { local: true }), runtime: new WidgetRuntime({}), private: true, version: "test", clientRoot: null });
    expect((await alone.request("http://evil.example/api/config", {}, here)).status).toBe(403);
    expect((await alone.request("http://127.0.0.1:3000/api/config", {}, here)).status).toBe(200);
  });

  it("opens the journal only on this machine, by its own name, and once it may edit", async () => {
    const { app } = await setup(new EditGate("correct horse", Date.now));
    const { app: open } = await setup(EditGate.open());
    // An entry is asked for by a widget, and this wall has none.
    for (const [path, found] of [["page?day=2026-07-04", 200], ["entries?widget=0.journal&day=2026-07-04", 404]] as const) {
      const ask = async (gated: Hono, remoteAddress: string, host = "localhost") => (await gated.request(`http://${host}/api/journal/${path}`, {}, { incoming: { socket: { remoteAddress } } })).status;
      expect(await ask(app, "127.0.0.1")).toBe(401);
      expect(await ask(open, "127.0.0.1")).toBe(found);
      expect(await ask(open, "192.168.1.20")).toBe(403);
      expect(await ask(open, "127.0.0.1", "elsewhere.example")).toBe(403);
    }
  });

  it("answers 404 for an API path it does not know, and the page for any other", async () => {
    const { app } = await setup();
    const api = await app.request("/api/nope");
    expect(api.status).toBe(404);
    expect(await api.json()).toEqual({ error: "Not found" });
    const page = await app.request("/somewhere");
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("<title>Marquee</title>");
  });

  it("has the page asked for again on every load, and lets hashed assets be kept", async () => {
    const { app } = await setup();
    expect((await app.request("/")).headers.get("cache-control")).toBe("no-cache");
    expect((await app.request("/somewhere")).headers.get("cache-control")).toBe("no-cache");
    expect((await app.request("/assets/index-abc123.js")).headers.get("cache-control")).toContain("immutable");
    expect((await app.request("/api/edit")).headers.get("cache-control")).toBeNull();
  });
});

describe("favicons", () => {
  it("fetches only a URL that is a bookmark on the wall", async () => {
    const { app } = await setup();
    const elsewhere = await app.request(`/api/favicon?url=${encodeURIComponent("http://192.168.1.1/")}`);
    expect(elsewhere.status).toBe(404);
  });
});

describe("build id", () => {
  it("names the built client, changes with it, and is null in dev", async () => {
    const dir = mkdtempSync(join(tmpdir(), "marquee-build-"));
    writeFileSync(join(dir, "index.html"), '<script src="/assets/index-aaa.js"></script>');
    const first = buildId(dir);
    expect(first).toMatch(/^[0-9a-f]{12}$/);
    writeFileSync(join(dir, "index.html"), '<script src="/assets/index-bbb.js"></script>');
    expect(buildId(dir)).not.toBe(first);
    expect(buildId(null)).toBeNull();
  });

  it("sends every widget's data after each config, so none is drawn from an old one", async () => {
    const { app, store } = await setup();
    const reader = (await app.request("/api/events")).body!.getReader();
    const events: string[] = [];
    void (async () => {
      for (let next = await reader.read(); !next.done; next = await reader.read()) events.push(...[...new TextDecoder().decode(next.value).matchAll(/^event: (\w+)/gm)].map((match) => match[1]!));
    })();
    await vi.waitFor(() => expect(events).toEqual(["hello", "config", "widgets"]));
    await store.edit((text) => ({ ok: true, text: text.replace("Home", "Hall") }));
    await vi.waitFor(() => expect(events.slice(3)).toEqual(["config", "widgets"]));
    await reader.cancel();
  });

  it("opens each event stream with the build", async () => {
    const { app } = await setup();
    const response = await app.request("/api/events");
    const reader = response.body!.getReader();
    const { value } = await reader.read();
    await reader.cancel();
    const text = new TextDecoder().decode(value);
    expect(text.startsWith("event: hello\n")).toBe(true);
    expect(text).toMatch(/"build":"[0-9a-f]{12}"/);
  });
});

describe("ConfigStore.edit", () => {
  it("runs edits one after another, so neither overwrites the other", async () => {
    const { store, path } = await setup();
    const add = (name: string) =>
      store.edit((text) => ({ ok: true, text: `${text}# ${name}\n` }));
    await Promise.all([add("first"), add("second")]);
    const text = readFileSync(path, "utf8");
    expect(text).toContain("# first");
    expect(text).toContain("# second");
  });
});
