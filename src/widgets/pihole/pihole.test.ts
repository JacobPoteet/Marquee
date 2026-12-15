import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseConfig } from "../../server/config.ts";
import { exampleWithWidget } from "../example.ts";
import type { WidgetOf } from "../schemas.ts";
import { hourly, piholeProvider } from "./provider.ts";
import type { PiholeData } from "./schema.ts";

// A fake Pi-hole. The first path step picks its behaviour:
//   v6     the v6 API, password "secret", sessions expire when told to
//   open   the v6 API with no password set
//   v5     the old PHP API only, so /api/... is a 404
let server: Server;
let base = "";
const logins: string[] = [];
let expire = false;
let blocking = "enabled";

beforeAll(async () => {
  server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://x");
    const [, mode, ...rest] = url.pathname.split("/");
    const path = rest.join("/");
    const json = (status: number, body: unknown) => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (mode === "v5") return response.writeHead(404).end("Not found");
    if (path === "api/auth" && request.method === "POST") {
      let body = "";
      for await (const chunk of request) body += chunk;
      logins.push(mode!);
      if (JSON.parse(body).password !== "secret") return json(401, { session: { valid: false, sid: null, message: "password incorrect" } });
      expire = false;
      return json(200, { session: { valid: true, sid: "sid-1", validity: 1800 } });
    }
    if (mode === "v6" && (request.headers["x-ftl-sid"] !== "sid-1" || expire)) {
      return json(401, { error: { key: "unauthorized", message: "Unauthorized" } });
    }
    if (path === "api/stats/summary") return json(200, { queries: { total: 89714, blocked: 16979, percent_blocked: 18.93 }, gravity: { domains_being_blocked: 1720687 } });
    if (path === "api/dns/blocking") return json(200, { blocking });
    if (path === "api/history") {
      const now = Math.floor(Date.now() / 1000);
      return json(200, { history: [{ timestamp: now - 600, blocked: 5 }, { timestamp: now - 300, blocked: 7 }, { timestamp: now - 2 * 3600, blocked: 40 }] });
    }
    json(404, { error: { key: "not_found", message: "Not found" } });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterAll(() => {
  server.close();
});

function widget(fields: string) {
  const result = parseConfig(`pages: [{ name: Home, widgets: [{ type: pihole, ${fields} }] }]`, { PIHOLE_PASSWORD: "secret" });
  if (!result.ok) throw new Error(result.errors.join("; "));
  return { widget: result.config.pages[0]!.widgets[0] as WidgetOf<"pihole">, client: result.clientConfig };
}

const run = async (w: WidgetOf<"pihole">, memory = new Map<string, unknown>()) =>
  (await piholeProvider.fetch(w, new AbortController().signal, memory)) as PiholeData;

describe("pihole provider", () => {
  it("reads the summary, blocking state and hourly chart, logging in once", async () => {
    const { widget: w } = widget(`url: "${base}/v6", password: "\${PIHOLE_PASSWORD}"`);
    const memory = new Map<string, unknown>();
    logins.length = 0;
    const data = await run(w, memory);
    expect(data).toMatchObject({ total: 89714, blocked: 16979, percent: 18.93, domains: 1720687, blocking: true });
    expect(data.hourly).toHaveLength(24);
    expect(data.hourly.reduce((a, b) => a + b, 0)).toBe(52);
    await run(w, memory);
    expect(logins).toEqual(["v6"]);
  });

  it("logs in again when the session expires", async () => {
    const { widget: w } = widget(`url: "${base}/v6", password: secret`);
    const memory = new Map<string, unknown>();
    await run(w, memory);
    logins.length = 0;
    expire = true;
    expect((await run(w, memory)).total).toBe(89714);
    expect(logins).toEqual(["v6"]);
  });

  it("works with no password when the Pi-hole has none, and says when blocking is off", async () => {
    blocking = "disabled";
    const data = await run(widget(`url: "${base}/open/admin"`).widget);
    blocking = "enabled";
    expect(data.blocking).toBe(false);
  });

  it("names a refused password, a missing one, and a v5 Pi-hole", async () => {
    await expect(run(widget(`url: "${base}/v6", password: wrong`).widget)).rejects.toThrow("Password refused");
    await expect(run(widget(`url: "${base}/v6"`).widget)).rejects.toThrow(/^Needs a password/);
    await expect(run(widget(`url: "${base}/v5"`).widget)).rejects.toThrow(/^No v6 API here/);
  });

  it("never sends the password to the screen", () => {
    const plain = widget(`url: "${base}/v6", password: plain-pass`).client;
    expect(JSON.stringify(plain)).not.toContain("plain-pass");
  });

  it("parses the commented example in config.example once uncommented", () => {
    const result = parseConfig(exampleWithWidget("pihole"), { PIHOLE_PASSWORD: "p" });
    expect(result.ok && result.config.pages[0]!.widgets.some((w) => w.type === "pihole")).toBe(true);
  });
});

describe("hourly", () => {
  it("sums 10-minute buckets into 24 hourly bars ending with the current hour", () => {
    const now = Date.UTC(2026, 11, 14, 20, 30) / 1000;
    const bars = hourly(
      [
        { timestamp: now - 60, blocked: 3 },
        { timestamp: now - 25 * 60, blocked: 4 },
        { timestamp: now - 3600, blocked: 10 },
        { timestamp: now - 30 * 3600, blocked: 99 },
      ],
      now * 1000,
    );
    expect(bars.at(-1)).toBe(7);
    expect(bars.at(-2)).toBe(10);
    expect(bars.reduce((a, b) => a + b, 0)).toBe(17);
  });
});
