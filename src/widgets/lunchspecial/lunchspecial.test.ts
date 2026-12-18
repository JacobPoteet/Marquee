import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { parseConfig } from "../../server/config.ts";
import { exampleWithWidget } from "../example.ts";
import { busySize } from "../placement.ts";
import type { WidgetOf } from "../schemas.ts";
import { lunchspecialProvider, summarise, type Report } from "./provider.ts";
import type { LunchData } from "./schema.ts";

const day = (i: number) => new Date(Date.UTC(2026, 10, 13 + i)).toISOString().slice(0, 10);

// Five weeks ending 2026-12-17, five games and four players a day.
const report = (now: Partial<Report["now"]> = {}): Report => ({
  now: { players: { new: 1, returning: 2 }, started: 4, pace: { typical: 5.3, days: 7 }, lastStartedAt: "2026-12-18T17:04:00Z", ...now },
  days: Array.from({ length: 35 }, (_, i) => ({ date: day(i), players: 4, started: 5 })),
  weeks: Array.from({ length: 5 }, (_, i) => ({ from: day(i * 7), active: 60 - i * 8 })),
  change: { delta: -8, clear: false },
  won: { n: 30, of: 35 },
  bookedAhead: 18,
});

// A fake LunchSpecial, password "secret". The first path step picks its
// behaviour: `old` has no wall route, `moved` redirects the login elsewhere.
let server: Server;
let base = "";
let session = 0;
let passwords: string[] = [];

beforeAll(async () => {
  server = createServer(async (request, response) => {
    const [, mode, ...rest] = (request.url ?? "/").split("/");
    const json = (status: number, body: unknown, headers = {}) => response.writeHead(status, { "content-type": "application/json", ...headers }).end(JSON.stringify(body));
    if (rest.join("/") === "api/admin/login") {
      let body = "";
      for await (const chunk of request) body += chunk;
      if (mode === "moved") return json(307, {}, { location: "/site/api/admin/login" });
      passwords.push(JSON.parse(body).password);
      if (JSON.parse(body).password !== "secret") return json(401, { error: "Wrong password" });
      return json(200, { ok: true }, { "set-cookie": `lunch_admin_session=s${++session}; Max-Age=604800; Path=/; HttpOnly; Secure; SameSite=Strict` });
    }
    if (request.headers.cookie !== `lunch_admin_session=s${session}`) return json(401, { error: "Not logged in" });
    if (mode === "old") return json(404, { error: "Not found" });
    json(200, report());
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterAll(() => {
  server.close();
});

beforeEach(() => {
  passwords = [];
  session = 1;
});

function widget(fields: string) {
  const result = parseConfig(`pages: [{ name: Home, widgets: [{ type: lunchspecial, ${fields} }] }]`, { LUNCHSPECIAL_PASSWORD: "secret" });
  if (!result.ok) throw new Error(result.errors.join("; "));
  return { widget: result.config.pages[0]!.widgets[0] as WidgetOf<"lunchspecial">, client: result.clientConfig };
}

const run = async (w: WidgetOf<"lunchspecial">, memory = new Map<string, unknown>()) =>
  (await lunchspecialProvider.fetch(w, new AbortController().signal, memory)) as LunchData;

describe("lunchspecial provider", () => {
  it("signs in once and keeps the session", async () => {
    const { widget: w } = widget(`url: "${base}/site", password: "\${LUNCHSPECIAL_PASSWORD}"`);
    const memory = new Map<string, unknown>();
    expect((await run(w, memory)).today).toEqual({ new: 1, returning: 2 });
    await run(w, memory);
    expect(passwords).toEqual(["secret"]);
  });

  it("signs in again when the session ends", async () => {
    const { widget: w } = widget(`url: "${base}/site/", password: secret`);
    const memory = new Map<string, unknown>();
    await run(w, memory);
    session++;
    expect((await run(w, memory)).booked).toBe(18);
    expect(passwords).toHaveLength(2);
  });

  it("names a refused password and a site too old for the route", async () => {
    await expect(run(widget(`url: "${base}/site", password: wrong`).widget)).rejects.toThrow("Password refused");
    await expect(run(widget(`url: "${base}/old", password: secret`).widget)).rejects.toThrow(/v1\.18\.0/);
  });

  it("does not carry the password to wherever a redirect points", async () => {
    await expect(run(widget(`url: "${base}/moved", password: secret`).widget)).rejects.toThrow("Answered 307");
    expect(passwords).toEqual([]);
  });

  it("never sends the password to the screen", () => {
    expect(JSON.stringify(widget(`password: plain-pass`).client)).not.toContain("plain-pass");
  });

  it("parses the commented example in config.example once uncommented", () => {
    const result = parseConfig(exampleWithWidget("lunchspecial"), { LUNCHSPECIAL_PASSWORD: "p" });
    expect(result.ok && result.config.pages[0]!.widgets.some((w) => w.type === "lunchspecial")).toBe(true);
  });
});

describe("summarise", () => {
  it("keeps the last two weeks of days and the five weekly totals", () => {
    const data = summarise(report());
    expect(data.days).toHaveLength(14);
    expect(data.days.at(-1)).toEqual({ date: "2026-12-17", players: 4 });
    expect(data.weeks.map((week) => week.players)).toEqual([60, 52, 44, 36, 28]);
  });

  it("states the pace in whole games, or not at all without a baseline", () => {
    expect(summarise(report()).ahead).toBe(-1);
    expect(summarise(report({ pace: { typical: 0.4, days: 7 } })).ahead).toBeNull();
    expect(summarise(report({ pace: null })).ahead).toBeNull();
  });

  it("calls a crowd only past what chance puts in a usual day", () => {
    const { widget: w } = widget("password: p, size: small");
    const level = (started: number) => lunchspecialProvider.activity!.level(w, summarise(report({ started })), 0);
    expect([6, 9, 10].map(level)).toEqual(["quiet", "quiet", "active"]);
    expect(busySize(w)).toBe("tall");
    const empty = { ...report({ started: 3 }), days: report().days.map((d) => ({ ...d, started: 0 })) };
    expect(summarise(empty).crowd).toBe(false);
  });

  it("takes turns on standby, with a crowd as news once a day", () => {
    const { widget: w } = widget("password: p, show: standby");
    const crowd = summarise(report({ started: 30 }));
    expect(lunchspecialProvider.activity!.level(w, crowd, 0)).toBe("quiet");
    expect(lunchspecialProvider.news!(w, crowd, 0)).toEqual([{ key: "crowd after 2026-12-17" }]);
    const none = summarise(report({ started: 0 }));
    expect(lunchspecialProvider.news!(w, none, 0)).toEqual([]);
    expect(lunchspecialProvider.turn!(w, none, 0)).toBe(true);
  });

  it("is idle until the first game of the day", () => {
    const { widget: w } = widget("password: p");
    expect(lunchspecialProvider.idle!(w, summarise(report({ started: 0 })), 0)).toBe(true);
    expect(lunchspecialProvider.idle!(w, summarise(report()), 0)).toBe(false);
  });
});
