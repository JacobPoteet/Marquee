import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { EditGate } from "./edit-gate.ts";
import { widgetTypes } from "../widgets/schemas.ts";
import { addable, applyWidgetEdit, fieldsOf, pageFields, type WidgetEdit } from "./fields.ts";
import { parseConfig, readConfig } from "./config.ts";
import { WidgetRuntime } from "./runtime.ts";
import { ConfigStore } from "./store.ts";

const yaml = `pages:
  - name: Home
    widgets:
      # The time, big.
      - type: clock
        size: large
      - type: tautulli
        url: \${TAUTULLI_URL}
        key: \${TAUTULLI_KEY}
      - type: sports
        teams: [ nfl/PIT ]
      - type: news
        feeds: [ "https://example.com/rss" ]
`;

const env = { TAUTULLI_URL: "http://plex.lan:8181", TAUTULLI_KEY: "secret" };

const edit = (text: string, widget: number, op: WidgetEdit["op"]) => applyWidgetEdit(text, { page: 0, widget, op });

function applied(text: string, widget: number, op: WidgetEdit["op"]): string {
  const result = edit(text, widget, op);
  if (!result.ok) throw new Error(result.error);
  expect(parseConfig(result.text, env).ok).toBe(true);
  return result.text;
}

describe("fieldsOf", () => {
  it("leaves out secrets and the keys the menu has its own controls for", () => {
    const keys = fieldsOf("tautulli").fields.map((field) => field.key);
    expect(keys).toContain("url");
    expect(keys).not.toContain("key");
    expect(keys).not.toContain("type");
    expect(keys).not.toContain("show");
  });

  it("leaves a secret out of a row or a group, and says there is one", () => {
    const { fields, elsewhere } = fieldsOf("calendar");
    expect(fields.find((field) => field.key === "calendars")).toMatchObject({ kind: "rows", keyed: true, fields: [{ key: "name" }] });
    expect(elsewhere).toEqual([]);
    expect(fieldsOf("arr").fields.find((field) => field.key === "sonarr")).toMatchObject({ kind: "group", keyed: true, fields: [{ key: "url" }] });
    expect(JSON.stringify(widgetTypes.map((type) => fieldsOf(type)))).not.toMatch(/"key":"(key|password|token|token_id|token_secret)"/);
  });

  it("describes each field the way its schema does", () => {
    const fields = new Map(fieldsOf("calendar").fields.map((field) => [field.key, field]));
    expect(fields.get("days")).toMatchObject({ kind: "number", integer: true, min: 1, max: 14, default: 3, optional: true });
    expect(fields.get("every")?.label).toBe("Every (min)");
    expect(fields.get("size")).toMatchObject({ kind: "choice", options: ["small", "wide", "tall", "large"] });
    expect(fields.get("shrink")).toMatchObject({ kind: "boolean", default: true });
    expect(fields.get("replaces")).toMatchObject({ kind: "list", optional: true });
    expect(fieldsOf("homelab").fields.find((field) => field.key === "every")?.label).toBe("Every (s)");
    expect(fieldsOf("search").fields.find((field) => field.key === "engine")).toMatchObject({ kind: "text", options: expect.arrayContaining(["google", "kagi"]) });
  });

  it("describes a nested group and a list of rows, but not a list of lists", () => {
    expect(fieldsOf("clock").fields.find((field) => field.key === "weather")).toMatchObject({
      kind: "group",
      optional: true,
      fields: [
        { key: "latitude", kind: "number", optional: false },
        { key: "longitude", kind: "number", optional: false },
        { key: "units", kind: "choice", default: "fahrenheit" },
        { key: "every", label: "Every (min)", default: 10 },
      ],
    });
    const services = fieldsOf("homelab").fields.find((field) => field.key === "services");
    expect(services).toMatchObject({ kind: "rows", min: 1, optional: false });
    expect(services?.fields?.map((field) => field.key)).toEqual(["name", "url", "check", "icon"]);
    expect(services?.bare).toBeUndefined();
    const feeds = fieldsOf("news").fields.find((field) => field.key === "feeds");
    expect(feeds).toMatchObject({ kind: "rows", bare: "url" });
    expect(feeds?.fields?.find((field) => field.key === "only")).toMatchObject({ kind: "list", label: "Only stories matching" });
    expect(fieldsOf("bookmarks").elsewhere).toEqual(["groups"]);
    expect(fieldsOf("news").elsewhere).toEqual([]);
  });

  it("says what ticks a habit in words", () => {
    const habits = fieldsOf("habits").fields.find((field) => field.key === "habits");
    const ticks = habits?.fields?.find((field) => field.key === "ticks");
    expect(ticks).toMatchObject({ label: "Ticked by", options: ["hand", "timer", "passage"] });
    expect(Object.keys(ticks?.words ?? {})).toEqual(ticks?.options);
  });

  it("marks a field set through ${NAME} as locked", () => {
    const [, tautulli] = pageFields(yaml);
    expect(tautulli?.fields.find((field) => field.key === "url")?.locked).toBe(true);
    expect(tautulli?.fields.find((field) => field.key === "every")?.locked).toBeUndefined();
  });
});

describe("applyWidgetEdit", () => {
  it("switches a widget to standby and back, leaving out the default", () => {
    const standby = applied(yaml, 0, { op: "show", show: "standby" });
    expect(standby).toContain("      - type: clock\n        size: large\n        show: standby\n");
    expect(standby).toContain("# The time, big.");
    expect(applied(standby, 0, { op: "show", show: "always" })).toBe(yaml);
  });

  it("writes always for a widget that stands by unless told otherwise", () => {
    const always = applied(yaml, 2, { op: "show", show: "always" });
    expect(always).toContain("teams: [ nfl/PIT ]\n        show: always\n");
    expect(applied(always, 2, { op: "show", show: "standby" })).toBe(yaml);
  });

  it("sets fields, and clearing one goes back to its default", () => {
    const text = applied(yaml, 3, { op: "set", values: { every: 10, title: "Headlines", prefer: ["Reuters", "AP"], shrink: false } });
    expect(text).toContain("        every: 10\n        title: Headlines\n        prefer: [ Reuters, AP ]\n        shrink: false\n");
    expect(applied(text, 3, { op: "set", values: { every: null, title: null, prefer: null, shrink: null } })).toBe(yaml);
  });

  it("refuses a secret, a field set in .env, and a ${NAME} value", () => {
    expect(edit(yaml, 1, { op: "set", values: { key: "mine" } })).toEqual({ ok: false, error: "key is not a setting the menu can change" });
    expect(edit(yaml, 1, { op: "set", values: { url: "http://evil.example" } })).toEqual({ ok: false, error: "Address is set in .env; change it there" });
    expect(edit(yaml, 0, { op: "set", values: { title: "${TAUTULLI_KEY}" } })).toMatchObject({ ok: false });
    expect(edit(yaml, 0, { op: "set", values: { type: "news" } })).toMatchObject({ ok: false });
  });

  it("refuses a value of the wrong kind", () => {
    expect(edit(yaml, 3, { op: "set", values: { every: "often" } })).toEqual({ ok: false, error: "Every (min) takes a number" });
  });

  it("sets a nested group in place, and clears it", () => {
    const text = applied(yaml, 0, { op: "set", values: { weather: { latitude: 40.44, longitude: -79.99 } } });
    expect(text).toContain("        size: large\n        weather:\n          latitude: 40.44\n          longitude: -79.99\n");
    const celsius = applied(text, 0, { op: "set", values: { weather: { latitude: 40.44, longitude: -79.99, units: "celsius" } } });
    expect(celsius).toContain("          longitude: -79.99\n          units: celsius\n");
    expect(applied(celsius, 0, { op: "set", values: { weather: null } })).toBe(yaml);
  });

  it("edits rows, keeping unchanged ones as written wherever they move", () => {
    const lab = `pages:
  - name: Home
    widgets:
      - type: homelab
        services:
          # The hypervisor.
          - { name: Proxmox, url: "https://proxmox.lan:8006", icon: proxmox }
          - name: NAS
            url: http://nas.lan:5000
            check: nas.lan:445
`;
    const proxmox = { name: "Proxmox", url: "https://proxmox.lan:8006", icon: "proxmox" };
    const text = applied(lab, 0, { op: "set", values: { services: [{ name: "NAS", url: "http://nas.lan:5000" }, proxmox, { name: "Plex", url: "http://plex.lan:32400" }] } });
    expect(text).toContain(`          - name: NAS
            url: http://nas.lan:5000
          # The hypervisor.
          - { name: Proxmox, url: "https://proxmox.lan:8006", icon: proxmox }
          - { name: Plex, url: http://plex.lan:32400 }
`);
    expect(edit(lab, 0, { op: "set", values: { services: [{ name: "NAS", port: 1 }] } })).toEqual({ ok: false, error: "port is not a setting of Services" });
  });

  it("writes a row with only its bare key as a string", () => {
    const text = applied(yaml, 3, { op: "set", values: { feeds: [{ url: "https://example.com/rss" }, { url: "https://npr.org/rss", name: "NPR", top: false }, { url: "https://b.example/rss" }] } });
    expect(text).toContain('        feeds: [ "https://example.com/rss", { url: https://npr.org/rss, name: NPR, top: false }, https://b.example/rss ]\n');
  });

  it("moves a widget, with its comment", () => {
    const text = applied(yaml, 0, { op: "move", index: 2 });
    const types = [...text.matchAll(/- type: (\w+)/g)].map((match) => match[1]);
    expect(types).toEqual(["tautulli", "sports", "clock", "news"]);
    expect(text).toContain("      # The time, big.\n      - type: clock");
  });

  it("refuses a widget that is not there", () => {
    expect(edit(yaml, 9, { op: "show", show: "off" })).toEqual({ ok: false, error: "That widget is not on the page" });
  });
});

describe("rows that hold a key", () => {
  const qb = `pages:
  - name: Home
    widgets:
      - type: qbittorrent
        clients:
          - { name: qBittorrent, url: "http://a.lan", password: "\${QB_A}", future: 1 }
          - { name: Seedbox, url: "http://b.lan", password: "\${QB_B}" }
`;
  const set = (clients: Record<string, string>[]) => {
    const result = edit(qb, 0, { op: "set", values: { clients } });
    if (!result.ok) throw new Error(result.error);
    return result.text;
  };

  it("are open to edit, though the key is in .env", () => {
    expect(pageFields(qb)[0]?.fields.find((field) => field.key === "clients")?.locked).toBeUndefined();
  });

  it("keep their key, and what this version does not know, through an edit", () => {
    const text = set([{ url: "http://new.lan" }, { name: "Seedbox", url: "http://b.lan" }]);
    expect(text).toContain('url: http://new.lan, password: "${QB_A}", future: 1');
    expect(text).toContain('{ name: Seedbox, url: "http://b.lan", password: "${QB_B}" }');
  });

  it("never pass a key to another row's address when one goes", () => {
    const text = set([{ name: "Seedbox", url: "http://moved.lan" }]);
    expect(text).not.toContain("QB_A");
    expect(set([{ name: "Third", url: "http://c.lan" }])).not.toMatch(/QB_[AB]/);
  });
});

describe("adding a widget", () => {
  const add = (type: string, values: object, held?: (name: string) => boolean) => applyWidgetEdit(yaml, { page: 0, widget: 0, op: { op: "add", type, values } } as WidgetEdit, held);

  it("puts it last, and picks up a key .env already has", () => {
    const result = add("github", {}, (name) => name === "GITHUB_TOKEN");
    expect(result).toEqual({ ok: true, text: `${yaml}      - type: github\n        token: "\${GITHUB_TOKEN}"\n` });
    expect(add("github", {})).toEqual({ ok: true, text: `${yaml}      - type: github\n` });
  });

  it("refuses a secret or a ${NAME} in its values", () => {
    expect(add("github", { token: "x" })).toMatchObject({ ok: false });
    expect(add("tautulli", { url: "${TAUTULLI_KEY}" })).toMatchObject({ ok: false });
  });

  it("lists the types by name", () => {
    const names = addable().map((type) => type.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });

  it("asks for all that each type cannot do without, but its keys", () => {
    const give: Record<string, unknown> = { url: "http://x.lan", latitude: 1, longitude: 2, services: [{ name: "X", url: "http://x.lan" }], clients: [{ url: "http://x.lan" }], symbols: [{ symbol: "AAPL" }], feeds: [{ url: "http://x.lan/rss" }], teams: [{ league: "nfl", team: "PIT" }], habits: [{ name: "Walk" }], sonarr: { url: "http://x.lan" }, calendars: [{ name: "Home" }] };
    for (const { type, fields } of addable()) {
      const values = Object.fromEntries(fields.filter(({ key, optional }) => !optional || key === "sonarr").map(({ key }) => [key, give[key]]));
      const result = add(type, values);
      if (!result.ok) throw new Error(`${type}: ${result.error}`);
      const reading = readConfig(result.text, env);
      expect(reading.ok && reading.problems.filter((problem) => problem.kind !== "key"), type).toEqual([]);
    }
  });
});

describe("widget menu routes", () => {
  async function setup(gate: EditGate) {
    const dir = mkdtempSync(join(tmpdir(), "marquee-menu-"));
    const path = join(dir, "dashboard.yaml");
    writeFileSync(path, yaml);
    const store = new ConfigStore(path, env);
    await store.reload();
    return { app: createApp({ store, gate, runtime: new WidgetRuntime({}), version: "test", clientRoot: null }), path };
  }
  const post = (body: unknown) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  it("needs the edit code", async () => {
    const { app } = await setup(new EditGate("code"));
    expect((await app.request("/api/widgets/fields")).status).toBe(401);
    expect((await app.request("/api/widgets", post({ page: 0, widget: 0, op: { op: "show", show: "off" } }))).status).toBe(401);
  });

  it("answers every widget's form and writes a change", async () => {
    const { app, path } = await setup(EditGate.open());
    const forms = (await (await app.request("/api/widgets/fields")).json()) as { fields: { key: string }[] }[];
    expect(forms).toHaveLength(4);
    expect(JSON.stringify(forms)).not.toContain("plex.lan");
    const response = await app.request("/api/widgets", post({ page: 0, widget: 0, op: { op: "show", show: "off" } }));
    expect(response.status).toBe(200);
    expect(readFileSync(path, "utf8")).toContain("show: off");
  });
});

describe("standby turns", () => {
  it("sets how long and how cluttered, with or without a director in the file, and leaves the rest alone", () => {
    const fresh = edit(yaml, 0, { op: "turns", stay: 20 });
    expect(fresh.ok && fresh.text.startsWith(yaml)).toBe(true);
    expect(fresh.ok && fresh.text).toContain("director:\n  stay: 20\n");
    const kept = edit(`director:\n  gap: 5 # quick\n${yaml}`, 0, { op: "turns", stay: 5, clutter: "light" });
    expect(kept.ok && kept.text).toContain("director:\n  gap: 5 # quick\n  stay: 5\n  clutter: light\n");
  });
});
