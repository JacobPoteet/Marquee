import { createServer, type Server } from "node:http";
import { createServer as createTcpServer, type Server as TcpServer } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseConfig } from "../../server/config.ts";
import { IconCache } from "../../server/icons.ts";
import { checkService } from "./check.ts";
import { HISTORY, homelabProvider } from "./provider.ts";
import type { HomelabData } from "./schema.ts";

let web: Server;
let tcp: TcpServer;
let base = "";
let tcpTarget = "";

beforeAll(async () => {
  web = createServer((request, response) => {
    const status = Number(request.url?.slice(1)) || 200;
    response.writeHead(status).end();
  });
  tcp = createTcpServer((socket) => socket.end());
  await new Promise<void>((resolve) => web.listen(0, "127.0.0.1", resolve));
  await new Promise<void>((resolve) => tcp.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(web.address() as { port: number }).port}`;
  tcpTarget = `127.0.0.1:${(tcp.address() as { port: number }).port}`;
});

afterAll(() => {
  web.close();
  tcp.close();
});

const signal = () => new AbortController().signal;

describe("checkService", () => {
  it("counts any HTTP answer below 500 as up, a login page included", async () => {
    expect(await checkService(`${base}/200`, signal())).toMatchObject({ up: true });
    expect(await checkService(`${base}/401`, signal())).toMatchObject({ up: true });
    expect(await checkService(`${base}/503`, signal())).toEqual({ up: false, reason: "Answered 503" });
  });

  it("checks a TCP port and names a refused connection", async () => {
    expect(await checkService(tcpTarget, signal())).toMatchObject({ up: true });
    expect(await checkService("127.0.0.1:1", signal())).toEqual({ up: false, reason: "Refused the connection" });
  });
});

describe("homelab provider", () => {
  function widget(services: string) {
    const result = parseConfig(`pages: [{ name: Home, widgets: [{ type: homelab, services: ${services} }] }]`, {});
    if (!result.ok) throw new Error(result.errors.join("; "));
    return result.config.pages[0]!.widgets[0] as Extract<(typeof result.config.pages)[0]["widgets"][0], { type: "homelab" }>;
  }

  it("keeps a capped history and the time of the last change per service", async () => {
    const lab = widget(`[{ name: Web, url: "${base}/200" }, { name: Down, url: "https://example.invalid", check: "${base}/500" }]`);
    const memory = new Map<string, unknown>();
    let data!: HomelabData;
    for (let i = 0; i < HISTORY + 3; i++) data = (await homelabProvider.fetch(lab, signal(), memory)) as HomelabData;

    const [web, down] = data.services;
    expect(web).toMatchObject({ up: true, history: Array(HISTORY).fill(true) });
    expect(down).toMatchObject({ up: false, reason: "Answered 500" });
    expect(down!.history).toHaveLength(HISTORY);
    const firstSince = down!.since;

    const again = (await homelabProvider.fetch(lab, signal(), memory)) as HomelabData;
    expect(again.services[1]!.since).toBe(firstSince);
  });

  it("never sends the check target to the screen", async () => {
    const lab = widget(`[{ name: Secret, url: "https://nas.lan", check: "${base}/200?token=abc" }]`);
    const data = await homelabProvider.fetch(lab, signal(), new Map());
    expect(JSON.stringify(data)).not.toContain("token");
  });

  it("refuses a check that is neither a URL nor host:port", () => {
    const result = parseConfig(`pages: [{ name: Home, widgets: [{ type: homelab, services: [{ name: X, url: "https://x.lan", check: "nas" }] }] }]`, {});
    expect(result.ok).toBe(false);
  });
});

describe("IconCache", () => {
  it("prefers SVG, falls back to PNG, and remembers a missing name", async () => {
    const asked: string[] = [];
    const fake = (async (url: string) => {
      asked.push(url);
      if (url.endsWith("/png/plex.png")) return new Response(new Uint8Array([1, 2, 3]));
      return new Response(null, { status: 404 });
    }) as typeof fetch;
    const icons = new IconCache(fake);

    expect(await icons.get("plex")).toMatchObject({ type: "image/png" });
    expect(await icons.get("plex")).toMatchObject({ type: "image/png" });
    expect(await icons.get("nope")).toBeNull();
    expect(await icons.get("nope")).toBeNull();
    expect(await icons.get("../etc/passwd")).toBeNull();
    expect(asked.filter((url) => url.includes("plex"))).toHaveLength(2);
    expect(asked.filter((url) => url.includes("nope"))).toHaveLength(2);
  });
});
