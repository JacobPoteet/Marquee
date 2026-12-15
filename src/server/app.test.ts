import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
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

async function setup() {
  const dir = mkdtempSync(join(tmpdir(), "marquee-app-"));
  const path = join(dir, "dashboard.yaml");
  writeFileSync(path, yaml);
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Marquee</title>");
  const store = new ConfigStore(path, {});
  await store.reload();
  const app = createApp({ store, gate: new EditGate(undefined), runtime: new WidgetRuntime({}), version: "test", clientRoot: dir });
  return { app, store, path };
}

describe("routes", () => {
  it("answers 404 for an API path it does not know, and the page for any other", async () => {
    const { app } = await setup();
    const api = await app.request("/api/nope");
    expect(api.status).toBe(404);
    expect(await api.json()).toEqual({ error: "Not found" });
    const page = await app.request("/somewhere");
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("<title>Marquee</title>");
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
