import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { catalog } from "../widgets/catalog.ts";
import { providers } from "../widgets/providers.ts";
import { widgetTypes } from "../widgets/schemas.ts";
import { createApp } from "./app.ts";
import { EditGate } from "./edit-gate.ts";
import { envExample } from "./env-example.ts";
import { EnvFile } from "./env-file.ts";
import type { Feature } from "./features.ts";
import { WidgetRuntime } from "./runtime.ts";
import { Setup } from "./setup.ts";
import { ConfigStore } from "./store.ts";

// Stands in for Tautulli: one key works.
const upstream = createServer((request, response) => {
  const good = request.url?.includes("apikey=good-key");
  response.setHeader("content-type", "application/json");
  response.end(JSON.stringify({ response: good ? { result: "success", data: { sessions: [] } } : { result: "error", message: "Invalid apikey" } }));
});
let base = "";
beforeAll(async () => {
  await new Promise<void>((done) => upstream.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${(upstream.address() as { port: number }).port}`;
});
afterAll(() => void upstream.close());

const page = (widgets: string) => `# Mine\npages:\n  - name: Home\n    widgets:\n${widgets}`;
const tested: string[] = [];
const feature: Feature = { id: "poet", env: "POET_TOKEN", label: "Poet token", used: "Writes a verse", from: "Ask a poet.", check: async (value) => (tested.push(value), value === "rhyme" ? null : "It does not rhyme") };

async function start(yaml: string, env = "", options: { gate?: EditGate; system?: Record<string, string>; fresh?: boolean; dir?: string; features?: Feature[] } = {}) {
  const dir = options.dir ?? mkdtempSync(join(tmpdir(), "marquee-setup-"));
  const [path, envPath] = [join(dir, "dashboard.yaml"), join(dir, ".env")];
  writeFileSync(path, yaml);
  if (env) writeFileSync(envPath, env);
  const file = new EnvFile(envPath, { ...options.system });
  const store = new ConfigStore(path, file.env, { keep: true });
  await store.reload();
  const setup = new Setup(store, file, { fresh: options.fresh, features: options.features ?? [feature] });
  const app = createApp({ store, gate: options.gate ?? EditGate.open(), runtime: new WidgetRuntime({}), setup, held: (name) => Boolean(file.env[name]), version: "test", clientRoot: null });
  return { dir, path, envPath, store, setup, app, file, info: () => setup.info(true) };
}

describe("what each widget needs", () => {
  it("has a way to come by every secret, so a new one is never left to a text editor", () => {
    for (const [type, provider] of Object.entries(providers)) {
      const { secret = [], keys = [] } = provider as { secret?: string[]; keys?: { path: string }[] };
      expect(keys.map((key) => key.path).sort(), type).toEqual([...secret].sort());
    }
  });

  it("is what .env.example lists; run npm run schema after changing a key", () => {
    expect(readFileSync(new URL("../../.env.example", import.meta.url), "utf8").replace(/\r\n/g, "\n")).toBe(envExample(providers));
  });

  it("covers every widget type in the list to add from", () => {
    expect(Object.keys(catalog).sort()).toEqual([...widgetTypes].sort());
  });
});

describe("Setup", () => {
  it("lists what is missing, saved and optional, and asks only for a widget that is on", async () => {
    const { info } = await start(
      page(`      - { type: github, token: "\${GITHUB_TOKEN}" }
      - { type: tautulli, url: "http://t.lan" }
      - { type: tautulli, show: off, url: "http://t.lan", key: "\${OTHER}" }
      - { type: pihole, url: "http://pi.lan" }
      - { type: calendar, calendars: [{ name: Home, url: "\${CAL_HOME}" }, { name: Work }] }
`),
      "GITHUB_TOKEN=abc\n",
    );
    const keys = (await info()).keys.map(({ id, label, state, ask, name, widget }) => [id, label, state, ask, name, widget]);
    expect(keys).toEqual([
      ["github:token", "GitHub token", "saved", false, "GITHUB_TOKEN", 0],
      ["tautulli:key", "Tautulli API key", "missing", true, null, 1],
      ["tautulli#2:key", "Tautulli API key", "missing", false, "OTHER", 2],
      ["pihole:password", "Pi-hole password", "optional", false, null, 3],
      ["calendar:calendars.0.url", "Calendar address (Home)", "missing", true, "CAL_HOME", 4],
      ["calendar:calendars.1.url", "Calendar address (Work)", "missing", true, null, 4],
      ["poet", "Poet token", "optional", false, "POET_TOKEN", null],
    ]);
  });

  it("tries a key, writes .env and the ${NAME}, and never says it back", async () => {
    const { setup, path, envPath, store, info, file } = await start(page(`      # Who is watching.\n      - type: tautulli\n        url: ${base}\n`), "# Mine\nPORT=3000\n");
    expect(await setup.save({ id: "tautulli:key", value: "bad-key", untested: false })).toMatchObject({ ok: false, tested: true });
    expect(readFileSync(envPath, "utf8")).toBe("# Mine\nPORT=3000\n");

    expect(await setup.save({ id: "tautulli:key", value: "good-key", untested: false })).toEqual({ ok: true, tested: true });
    expect(readFileSync(envPath, "utf8")).toBe("# Mine\nPORT=3000\nTAUTULLI_KEY=good-key\n");
    expect(readFileSync(`${envPath}.bak`, "utf8")).toBe("# Mine\nPORT=3000\n");
    expect(readFileSync(path, "utf8")).toBe(page(`      # Who is watching.\n      - type: tautulli\n        url: ${base}\n        key: "\${TAUTULLI_KEY}"\n`));
    expect(store.config?.pages[0]?.widgets[0]).toMatchObject({ type: "tautulli", key: "good-key" });
    expect(file.env.TAUTULLI_KEY).toBe("good-key");
    expect(JSON.stringify([await info(), store.state])).not.toContain("good-key");
  });

  it("saves a key that fails its test when told to, and one name never serves two places", async () => {
    const { setup, path, envPath } = await start(page(`      - { type: tautulli, url: "${base}", key: "\${TAUTULLI_KEY}" }\n      - { type: tautulli, url: "${base}" }\n`), "TAUTULLI_KEY=good-key\n");
    expect(await setup.save({ id: "tautulli#2:key", value: "second", untested: true })).toEqual({ ok: true, tested: false });
    expect(readFileSync(envPath, "utf8")).toBe("TAUTULLI_KEY=good-key\nTAUTULLI_KEY_2=second\n");
    expect(readFileSync(path, "utf8")).toContain('key: "${TAUTULLI_KEY_2}"');
  });

  it("names a calendar's address after the calendar", async () => {
    const { setup, envPath, path } = await start(page("      - { type: calendar, calendars: [{ name: Ballet & Tap }] }\n"));
    expect(await setup.save({ id: "calendar:calendars.0.url", value: "https://cal.example/a b'\"#.ics", untested: true })).toMatchObject({ ok: true });
    expect(readFileSync(envPath, "utf8")).toContain("CAL_BALLET_TAP=");
    expect(readFileSync(path, "utf8")).toContain('url: "${CAL_BALLET_TAP}"');
  });

  it("leaves alone a name set outside the file, and settings the app may not write", async () => {
    const { setup } = await start(page('      - { type: github, token: "${GITHUB_TOKEN}" }\n      - { type: lunchspecial, password: "${MARQUEE_CLAUDE}" }\n'), "GITHUB_TOKEN=file\n", { system: { GITHUB_TOKEN: "system" } });
    expect(await setup.save({ id: "github:token", value: "x", untested: true })).toMatchObject({ ok: false, error: expect.stringContaining("outside Marquee") });
    expect(await setup.save({ id: "lunchspecial:password", value: "C:/evil.exe", untested: true })).toMatchObject({ ok: false, error: "Set MARQUEE_CLAUDE in .env by hand" });
    expect(await setup.save({ id: "PATH", value: "x", untested: true })).toMatchObject({ ok: false });
  });

  it("checks a feature's key, and a saved one takes up its offer", async () => {
    const { dir, setup, info, envPath } = await start(page("      - type: clock\n"));
    expect((await info()).offers).toEqual([]);
    expect(await setup.save({ id: "poet", value: "prose", untested: false })).toEqual({ ok: false, error: "It does not rhyme", tested: true });
    expect(await setup.save({ id: "poet", value: "rhyme", untested: false })).toEqual({ ok: true, tested: true });
    expect(tested).toEqual(["prose", "rhyme"]);
    expect(readFileSync(envPath, "utf8")).toBe("POET_TOKEN=rhyme\n");
    expect(existsSync(join(dir, "setup.json"))).toBe(true);
  });

  it("offers what an update brings once, and welcomes only a first start", async () => {
    const yaml = page("      - type: clock\n");
    const old = await start(yaml);
    expect(await old.info()).toMatchObject({ welcome: false, offers: [] });
    // The next version has one feature more.
    const bell: Feature = { id: "bell", env: "BELL_KEY", label: "Bell key", used: "Rings", from: "The belfry." };
    const next = await start(yaml, "", { dir: old.dir, features: [feature, bell] });
    expect((await next.info()).offers).toEqual([{ id: "key:bell", title: "Bell key", about: "Rings.", key: "bell" }]);
    await next.setup.apply({ op: "seen", id: "key:bell" });
    expect((await (await start(yaml, "", { dir: old.dir, features: [feature, bell] })).info()).offers).toEqual([]);

    const first = await start(yaml, "", { fresh: true });
    expect((await first.info()).welcome).toBe(true);
    await first.setup.apply({ op: "seen", id: "welcome" });
    expect((await first.info()).welcome).toBe(false);
  });

  it("remembers Not now", async () => {
    const yaml = page("      - type: github\n");
    const { dir, setup, info } = await start(yaml);
    expect((await info()).keys[0]).toMatchObject({ id: "github:token", ask: true });
    await setup.apply({ op: "later", id: "github:token" });
    expect((await (await start(yaml, "", { dir })).info()).keys[0]).toMatchObject({ state: "missing", ask: false });
  });

  it("notes what it does not know in either file, until read", async () => {
    const { info, setup } = await start(page('      - type: toaster\n      # - { type: news, key: "${SOMEDAY}" }\n      - type: clock\n        sparkle: true\n'), "FUTURE_TOKEN=secret-value\nSOMEDAY=1\nGITHUB_TOKEN=1\nPORT=1\n");
    const { notes } = await info();
    expect(notes.map((note) => note.text)).toEqual([
      expect.stringContaining("no widget called “toaster”"),
      expect.stringContaining("Clock has no setting called “sparkle”"),
      expect.stringContaining(".env has FUTURE_TOKEN"),
    ]);
    expect(JSON.stringify(notes)).not.toContain("secret-value");
    await setup.apply({ op: "read" });
    expect((await info()).notes.every((note) => note.read)).toBe(true);
  });

  it("sets the wall's place", async () => {
    const { setup, path, store } = await start(page("      - type: clock\n"));
    expect(await setup.apply({ op: "place", latitude: 40.44, longitude: -79.99 })).toEqual({ ok: true });
    expect(readFileSync(path, "utf8")).toContain("location:\n  latitude: 40.44\n  longitude: -79.99\n");
    expect(store.config?.location).toEqual({ latitude: 40.44, longitude: -79.99 });
  });
});

describe("setup routes", () => {
  const post = (body: unknown) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const from = (remoteAddress: string) => ({ incoming: { socket: { remoteAddress } } });

  it("needs the edit code to see anything", async () => {
    const { app } = await start(page("      - type: github\n"), "", { gate: new EditGate("correct horse") });
    for (const path of ["/api/setup", "/api/widgets/addable"]) expect((await app.request(`http://localhost${path}`, {}, from("127.0.0.1"))).status).toBe(401);
    expect((await app.request("http://localhost/api/setup/key", post({ id: "github:token", value: "x", untested: true }), from("127.0.0.1"))).status).toBe(401);
  });

  it("takes a key only from this machine, asked for by its own name", async () => {
    const { app, envPath } = await start(page("      - type: github\n"));
    const send = async (address: string, host: string) => (await app.request(`http://${host}/api/setup/key`, post({ id: "github:token", value: "abc", untested: true }), from(address))).status;
    expect(await send("192.168.1.20", "localhost")).toBe(403);
    expect(await send("127.0.0.1", "elsewhere.example")).toBe(403);
    expect(existsSync(envPath)).toBe(false);
    expect(await send("127.0.0.1", "localhost")).toBe(200);
    expect(readFileSync(envPath, "utf8")).toBe("GITHUB_TOKEN=abc\n");
    const answer = await app.request("http://localhost/api/setup", {}, from("192.168.1.20"));
    expect(answer.headers.get("cache-control")).toBe("no-store");
    expect(await answer.json()).toMatchObject({ here: false });
  });

  it("refuses a key of several lines", async () => {
    const { app } = await start(page("      - type: github\n"));
    const answer = await app.request("http://localhost/api/setup/key", post({ id: "github:token", value: "a\nMARQUEE_EDIT_OPEN=1", untested: true }), from("127.0.0.1"));
    expect(answer.status).toBe(400);
  });
});

describe("EnvFile", () => {
  it("follows the file, and lets the system's own variables win", () => {
    const path = join(mkdtempSync(join(tmpdir(), "marquee-env-")), ".env");
    writeFileSync(path, "\uFEFFA=1\nB=file\n");
    const env: Record<string, string | undefined> = { B: "system" };
    const file = new EnvFile(path, env);
    expect(env).toEqual({ A: "1", B: "system" });
    writeFileSync(path, "C=3\n");
    expect(file.load()).toBe(true);
    expect(env).toEqual({ B: "system", C: "3" });
    expect(file.load()).toBe(false);
  });
});
