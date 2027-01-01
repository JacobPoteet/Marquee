import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cleanMessage, isSlip, shapeOf, worthReporting } from "../shared/faults.ts";
import { bodyOf, cameBack, Faults, MAX_ISSUES_A_DAY, tableOf, titleOf, withTable, type Sighting } from "./faults.ts";
import { createApp } from "./app.ts";
import { EditGate } from "./edit-gate.ts";
import { WidgetRuntime } from "./runtime.ts";
import { ConfigStore } from "./store.ts";
import type { Providers } from "../widgets/provider.ts";

const T0 = Date.parse("2027-01-02T12:00:00Z");
const HOUR = 60 * 60_000;
const BUILT = "2027-01-01T10:00:00.000Z";

function github(issue: Record<string, unknown> = {}) {
  const calls: { method: string; url: string; body: Record<string, unknown> | undefined }[] = [];
  const state: Record<string, unknown> = { number: 7, state: "open", body: "", ...issue };
  const send = (async (url: string, init: RequestInit) => {
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
    calls.push({ method: init.method!, url, body });
    if (init.method !== "GET" && !url.endsWith("/comments")) Object.assign(state, body);
    return new Response(JSON.stringify(state));
  }) as unknown as typeof fetch;
  return { calls, send };
}

function start({ token = "secret-token", built = BUILT as string | null, hub = github(), path = join(mkdtempSync(join(tmpdir(), "marquee-faults-")), "faults.json") } = {}) {
  const clock = { now: T0 };
  const env = { MARQUEE_REPORT_TOKEN: token, NAS_PASSWORD: "hunter22" };
  const faults = new Faults({ path, version: "0.16.0", built, env, now: () => clock.now, send: hub.send });
  return { faults, clock, hub, path };
}

const slip = (message = "x is undefined", at = "src/widgets/sports/espn.ts"): Sighting => ({
  kind: "check",
  place: "sports",
  error: { name: "TypeError", message, stack: `TypeError: ${message}\n    at read (file:///C:/Users/someone/Marquee/${at}:12:5)` },
});
const only = (faults: Faults) => [...faults.entries][0]!;

describe("what counts as Marquee's own error", () => {
  it("is a slip in the code, and not a service that failed", () => {
    expect(isSlip(new TypeError("Cannot read properties of undefined (reading 'id')"))).toBe(true);
    expect(isSlip(new TypeError("fetch failed", { cause: new Error("ECONNREFUSED") }))).toBe(false);
    expect(isSlip(Object.assign(new TypeError("Invalid URL"), { code: "ERR_INVALID_URL" }))).toBe(false);
    for (const error of [new Error("Token refused"), new SyntaxError("Unexpected token <"), "no"]) expect(isSlip(error)).toBe(false);
  });

  it("leaves out extensions, the network, and scripts that are not ours", () => {
    const error = { name: "TypeError", message: "x", stack: "at a (http://localhost:3000/assets/index-a.js:1:2)" };
    expect(worthReporting(error, false)).toBe(true);
    expect(worthReporting({ ...error, stack: "at a (https://cdn.example/a.js:1:2)" }, false)).toBe(false);
    expect(worthReporting({ ...error, stack: "at a (chrome-extension://abc/a.js:1:2)" }, true)).toBe(false);
    expect(worthReporting({ ...error, message: "Failed to fetch" }, true)).toBe(false);
  });

  it("reads the same across builds", () => {
    expect(shapeOf("t is not a function")).toBe(shapeOf("e is not a function"));
    expect(shapeOf("reading 'map' of undefined")).not.toBe(shapeOf("reading 'id' of undefined"));
  });
});

describe("Faults", () => {
  it("keeps one entry a bug, counts it once in ten minutes, and has it after a restart", async () => {
    const { faults, clock, path } = start({ token: "" });
    await faults.note(slip());
    await faults.note(slip());
    clock.now += HOUR;
    await faults.note(slip());
    const [id, seen] = only(faults);
    expect(seen).toMatchObject({ count: 2, where: "src/widgets/sports/espn.ts:12:5", issue: null });
    const again = start({ token: "", path });
    await again.faults.note(slip());
    expect(again.faults.entries.get(id)?.count).toBe(3);
  });

  it("puts nothing from the wall in the issue, and no secret in the file", async () => {
    const { faults, path } = start({ token: "" });
    await faults.note(slip("bad answer from https://me:pw@10.0.0.5:8989/api?key=abc with hunter22"));
    const [id, seen] = only(faults);
    expect(titleOf(id, seen) + bodyOf(id, seen)).not.toMatch(/bad answer|10\.0\.0\.5|someone/);
    expect(readFileSync(path, "utf8")).not.toMatch(/hunter22|pw@|key=abc|someone/);
    expect(seen.message).toContain("10.0.0.5:8989/api");
  });

  it("keeps no message from the journal's code", async () => {
    const { faults } = start({ token: "" });
    await faults.note(slip("Dear diary", "src/server/journal.ts"));
    expect(only(faults)[1].message).not.toContain("diary");
    expect(cleanMessage(`Unexpected token 'D', "Dear diary" is not valid JSON`)).not.toContain("diary");
  });

  it("takes only known names and places from a page", async () => {
    const { faults } = start({ token: "" });
    await faults.note({ kind: "tile", place: "10.0.0.5", error: { name: "Buy@now", message: "x", stack: "" }, fromPage: true });
    expect(only(faults)[1]).toMatchObject({ name: "Error", place: "wall" });
  });

  it("files once, then brings the same issue up to date an hour later", async () => {
    const { faults, clock, hub } = start();
    await faults.note(slip());
    clock.now += HOUR / 2;
    await faults.note(slip());
    expect(hub.calls.map(({ method }) => method)).toEqual(["POST"]);
    expect(hub.calls[0]!.body!.labels).toEqual(["bug", "auto-report"]);
    clock.now += HOUR;
    await faults.note(slip());
    expect(hub.calls.map(({ method }) => method)).toEqual(["POST", "GET", "PATCH"]);
    expect(String(hub.calls[2]!.body!.body)).toContain("3 times");
  });

  it("files nothing with no token or from a checkout in dev", async () => {
    for (const options of [{ token: "" }, { built: null }]) {
      const { faults, hub } = start(options);
      await faults.note(slip());
      expect(faults.entries.size).toBe(1);
      expect(hub.calls).toEqual([]);
    }
  });

  it("sends at the next start what it could not send before", async () => {
    const down = { ...github(), send: (async () => new Response("", { status: 503 })) as unknown as typeof fetch };
    const first = start({ hub: down });
    await first.faults.note(slip());
    expect(only(first.faults)[1].issue).toBeNull();
    const next = start({ path: first.path });
    next.clock.now += 2 * HOUR;
    await next.faults.catchUp();
    expect(next.hub.calls).toHaveLength(1);
    await next.faults.catchUp();
    expect(next.hub.calls).toHaveLength(1);
  });

  it("opens only so many issues a day", async () => {
    const { faults, hub } = start();
    for (let i = 0; i <= MAX_ISSUES_A_DAY; i++) await faults.note(slip("x", `src/widgets/w${i}/a.ts`));
    expect(hub.calls).toHaveLength(MAX_ISSUES_A_DAY);
  });

  it("reopens a fixed bug only from a build made after the close", () => {
    const issue = { state: "closed", state_reason: "completed", closed_at: "2027-01-01T12:00:00Z" };
    expect(cameBack(issue, BUILT)).toBe(false);
    expect(cameBack(issue, "2027-01-03T00:00:00Z")).toBe(true);
    expect(cameBack({ ...issue, state_reason: "not_planned" }, "2027-01-03T00:00:00Z")).toBe(false);
  });

  it("leaves your notes in the issue alone", async () => {
    const { faults } = start({ token: "" });
    await faults.note(slip());
    const [id, seen] = only(faults);
    const next = withTable(`Mine\n${bodyOf(id, seen)}`, tableOf({ ...seen, count: 9 }));
    expect(next).toMatch(/^Mine\n/);
    expect(next).toContain("9 times");
  });
});

describe("where errors come from", () => {
  it("hears of a check that slipped, and not of a service that is down", async () => {
    const seen: string[] = [];
    const run = async (error: Error) => {
      const providers = { clock: { every: () => HOUR, fetch: async () => { throw error; } } } as unknown as Providers;
      const runtime = new WidgetRuntime(providers, Date.now, (kind, type) => seen.push(`${kind} ${type}`));
      const path = join(mkdtempSync(join(tmpdir(), "marquee-faults-")), "dashboard.yaml");
      writeFileSync(path, "pages:\n  - widgets:\n      - type: clock\n");
      const store = new ConfigStore(path, {});
      await store.reload();
      runtime.apply(store.config);
      await new Promise((resolve) => setTimeout(resolve, 20));
      runtime.close();
    };
    await run(new Error("Refused"));
    expect(seen).toEqual([]);
    await run(new TypeError("x is undefined"));
    expect(seen).toEqual(["check clock"]);
  });

  it("takes a page's report with no edit code, and turns away anything else", async () => {
    const { faults } = start({ token: "" });
    const store = new ConfigStore("none.yaml", {});
    const app = createApp({ store, gate: new EditGate(undefined), runtime: new WidgetRuntime({}), faults, version: "test", clientRoot: null });
    const post = async (body: unknown, site = "same-origin") => (await app.request("/api/faults", { method: "POST", headers: { "sec-fetch-site": site }, body: JSON.stringify(body) })).status;
    expect(await post({ kind: "tile", place: "sports", name: "TypeError", message: "x", stack: "" })).toBe(204);
    expect(await post({ kind: "engine", place: "sports", name: "TypeError", message: "x", stack: "" })).toBe(400);
    expect(await post({ kind: "tile", place: "sports", name: "TypeError", message: "x", stack: "" }, "cross-site")).toBe(403);
    await faults.catchUp();
    expect(only(faults)[1]).toMatchObject({ kind: "tile", place: "sports" });
  });
});
