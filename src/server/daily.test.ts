import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { DailyInfo } from "../shared/daily.ts";
import { dayOf } from "../shared/daily.ts";
import { createApp } from "./app.ts";
import { applyDailyEdit, Daily } from "./daily.ts";
import { EditGate } from "./edit-gate.ts";
import { epub, yearBook } from "./fake-epub.ts";
import { WidgetRuntime } from "./runtime.ts";
import { ConfigStore } from "./store.ts";

const yaml = `# My wall
pages:
  - name: Home # the only one
    widgets:
      - { type: clock }
`;

async function setup({ text = yaml, gate = EditGate.open(), own = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "marquee-daily-"));
  const path = join(dir, "dashboard.yaml");
  writeFileSync(path, text);
  const store = new ConfigStore(path, {});
  await store.reload();
  const runtime = new WidgetRuntime({ clock: { every: () => 60_000, enabled: () => true, fetch: async () => null, recap: (_widget, { since }) => [{ kind: "ring", camera: "Door", at: new Date(since).toISOString() }] } });
  runtime.apply(store.config);
  const app = createApp({ store, gate, runtime, daily: new Daily(store, own), version: "test", clientRoot: null });
  const info = async (day: string) => (await (await app.request(`/api/daily?day=${day}`)).json()) as DailyInfo;
  const post = (url: string, body: unknown) => app.request(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const upload = (bytes: Buffer) => app.request("/api/daily/book", { method: "POST", headers: { "content-type": "application/epub+zip" }, body: new Uint8Array(bytes) });
  return { dir, path, store, runtime, app, info, post, upload };
}

describe("the daily page's routes", () => {
  it("answers with no book, and refuses a day that is not one", async () => {
    const { app, info, runtime } = await setup();
    expect(await info("2026-01-12")).toEqual({ day: "2026-01-12", seen: false, book: null, passage: null, problem: null });
    expect((await app.request("/api/daily?day=yesterday")).status).toBe(400);
    runtime.close();
  });

  it("takes a book, keeps it beside the config and serves the day's passage", async () => {
    const { dir, path, upload, info, runtime } = await setup();
    const answer = await upload(yearBook("Mornings: a Year!"));
    expect(await answer.json()).toEqual({ title: "Mornings: a Year!", author: "N. & O. Body", count: 365 });
    expect(existsSync(join(dir, "books", "mornings-a-year.epub"))).toBe(true);
    const text = readFileSync(path, "utf8");
    expect(text).toContain("# the only one");
    expect(text).toContain("book: books/mornings-a-year.epub");
    expect((await info("2026-07-04")).passage?.title).toBe("Day 4 of July");
    runtime.close();
  });

  it("keeps the book it has when the next file is no daily reader", async () => {
    const { upload, info, store, runtime } = await setup();
    await upload(yearBook());
    const bad = await upload(epub(["<h1>One</h1><p>A novel.</p>"]));
    expect(bad.status).toBe(409);
    expect((await bad.json()) as { error: string }).toMatchObject({ error: expect.stringContaining("No dated passages") });
    expect(store.config?.daily?.book).toBe("books/a-year-of-mornings.epub");
    expect((await info("2026-07-04")).passage).not.toBeNull();
    runtime.close();
  });

  it("says so when the book is gone or has nothing for the day", async () => {
    const missing = await setup({ text: `${yaml}daily: { book: books/none.epub }\n` });
    expect((await missing.info("2026-01-12")).problem).toContain("missing");
    missing.runtime.close();
    const { upload, info, runtime } = await setup();
    await upload(epub(["<h2>January 1</h2><h2>One</h2><p>Only this.</p>"]));
    expect(await info("2026-01-02")).toMatchObject({ passage: null, problem: "The book has no passage for today." });
    runtime.close();
  });

  it("remembers the last day read, over a restart, and never goes back", async () => {
    const { post, info, store, runtime } = await setup();
    const today = dayOf(Date.now(), "00:00");
    expect((await post("/api/daily/seen", { day: "2026-01-12" })).status).toBe(200);
    expect((await post("/api/daily/seen", { day: "2026-01-10" })).status).toBe(200);
    expect((await info("2026-01-12")).seen).toBe(true);
    expect((await info("2026-01-13")).seen).toBe(false);
    expect((await new Daily(store).info("2026-01-12")).seen).toBe(true);
    // Far ahead would hide the page until then.
    expect((await post("/api/daily/seen", { day: "2999-01-01" })).status).toBe(400);
    expect((await post("/api/daily/seen", { day: today })).status).toBe(200);
    runtime.close();
  });

  it("changes settings, and never a path", async () => {
    const { post, store, runtime } = await setup();
    expect((await post("/api/daily", { day_start: "05:30", minutes: 20 })).status).toBe(200);
    expect(store.config?.daily).toMatchObject({ enabled: true, day_start: "05:30", minutes: 20 });
    expect((await post("/api/daily", { book: "../../secret.epub" })).status).toBe(400);
    expect((await post("/api/daily", { day_start: "18:00" })).status).toBe(400);
    expect(store.config?.daily?.book).toBeUndefined();
    runtime.close();
  });

  it("needs the edit code for every change", async () => {
    const { post, upload, dir, runtime } = await setup({ gate: new EditGate("a-long-code") });
    expect((await post("/api/daily", { minutes: 5 })).status).toBe(401);
    expect((await post("/api/daily/seen", { day: "2026-01-12" })).status).toBe(401);
    expect((await upload(yearBook())).status).toBe(401);
    expect(existsSync(join(dir, "books"))).toBe(false);
    runtime.close();
  });

  it("writes nothing beside the tracked example", async () => {
    const { post, upload, dir, info, runtime } = await setup({ own: false });
    expect((await upload(yearBook())).status).toBe(409);
    await post("/api/daily/seen", { day: "2026-01-12" });
    expect((await info("2026-01-12")).seen).toBe(true);
    expect(existsSync(join(dir, "daily.json"))).toBe(false);
    runtime.close();
  });

  it("asks the widgets about the night, and bounds what it asks", async () => {
    const { app, runtime } = await setup();
    const until = Date.now();
    const since = until - 11 * 3_600_000;
    const answer = await app.request(`/api/daily/overnight?since=${since}&until=${until}`);
    expect(await answer.json()).toEqual([{ kind: "ring", camera: "Door", at: new Date(since).toISOString() }]);
    expect((await app.request(`/api/daily/overnight?since=1&until=${until}`)).status).toBe(400);
    runtime.close();
  });
});

describe("applyDailyEdit", () => {
  it("fills a daily block whose keys are all commented out, and keeps the comments", () => {
    const result = applyDailyEdit(`daily:\n  # minutes: 5\npages: []\n`, { bell: false });
    expect(result).toMatchObject({ ok: true });
    if (result.ok) {
      expect(result.text).toContain("# minutes: 5");
      expect(result.text).toContain("bell: false");
    }
  });

  it("leaves something it does not know alone", () => {
    expect(applyDailyEdit("daily: yes please\n", { bell: false })).toEqual({ ok: false, error: "Edit daily in dashboard.yaml" });
  });
});
