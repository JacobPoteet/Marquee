import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseConfig } from "../../server/config.ts";
import { exampleWithWidget } from "../example.ts";
import type { WidgetOf } from "../schemas.ts";
import { qbittorrentProvider } from "./provider.ts";
import type { QbittorrentData } from "./schema.ts";

// A fake qBittorrent. The first path step picks its behaviour:
//   open   needs no login
//   locked needs admin/secret
//   banned refuses every login with 403
//   host   answers 401 to everything, like a failed Host header check
let server: Server;
let base = "";
const logins: string[] = [];

const torrents = [
  { name: "Slow One", state: "downloading", progress: 0.25, dlspeed: 1_000, eta: 7200 },
  { name: "Fast One", state: "downloading", progress: 0.6, dlspeed: 9_000_000, eta: 90 },
  { name: "Stuck", state: "stalledDL", progress: 0.1, dlspeed: 0, eta: 8640000 },
  { name: "Paused", state: "pausedDL", progress: 0.5, dlspeed: 0, eta: 8640000 },
  { name: "Done A", state: "uploading", progress: 1, dlspeed: 0, eta: 8640000 },
  { name: "Done B", state: "stalledUP", progress: 1, dlspeed: 0, eta: 8640000 },
];

beforeAll(async () => {
  server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://x");
    const [, mode, ...rest] = url.pathname.split("/");
    const path = rest.join("/");
    const json = (body: unknown) => response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (mode === "host") return response.writeHead(401).end("Unauthorized");
    if (path === "api/v2/auth/login") {
      let body = "";
      for await (const chunk of request) body += chunk;
      logins.push(mode!);
      if (mode === "banned") return response.writeHead(403).end("Forbidden");
      const form = new URLSearchParams(body);
      if (form.get("username") === "admin" && form.get("password") === "secret") {
        return response.writeHead(200, { "set-cookie": "SID=abc123; HttpOnly; path=/" }).end("Ok.");
      }
      return response.writeHead(200).end("Fails.");
    }
    if (mode !== "open" && request.headers.cookie !== "SID=abc123") return response.writeHead(403).end("Forbidden");
    if (path === "api/v2/transfer/info") return json({ dl_info_speed: 9_001_000, up_info_speed: 182 });
    if (path === "api/v2/torrents/info") return json(torrents);
    response.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterAll(() => {
  server.close();
});

function widget(clients: string, env: Record<string, string> = {}) {
  const result = parseConfig(`pages: [{ name: Home, widgets: [{ type: qbittorrent, clients: ${clients} }] }]`, env);
  if (!result.ok) throw new Error(result.errors.join("; "));
  return { widget: result.config.pages[0]!.widgets[0] as WidgetOf<"qbittorrent">, client: result.clientConfig };
}

const run = async (w: WidgetOf<"qbittorrent">, memory = new Map<string, unknown>()) =>
  (await qbittorrentProvider.fetch(w, new AbortController().signal, memory)) as QbittorrentData;

describe("qbittorrent provider", () => {
  it("asks for a wide tile for one download and large for more", () => {
    const download = { name: "A", client: "qBittorrent", progress: 0.5, speed: 1, eta: 60 };
    const data = (n: number): QbittorrentData => ({ clients: [], down: 1, up: 0, active: Array.from({ length: n }, () => download) });
    const grow = qbittorrentProvider.activity!.grow!;
    const w = {} as WidgetOf<"qbittorrent">;
    expect(grow(w, data(1))).toBe("wide");
    expect(grow(w, data(2))).toBeUndefined();
    // A tall tile is no longer a size it takes.
    expect(parseConfig(`pages: [{ name: Home, widgets: [{ type: qbittorrent, size: tall, clients: [{ url: "http://qb.lan" }] }] }]`, {}).ok).toBe(false);
  });

  it("reads speeds, counts and the active downloads, fastest first, without a login when none is needed", async () => {
    const data = await run(widget(`[{ url: "${base}/open" }]`).widget);
    expect(data.clients).toEqual([{ ok: true, name: "qBittorrent", down: 9_001_000, up: 182, leeching: 4, seeding: 2 }]);
    expect(data.active.map((d) => d.name)).toEqual(["Fast One", "Slow One", "Stuck"]);
    expect(data.active.find((d) => d.name === "Stuck")?.eta).toBeNull();
  });

  it("logs in once and reuses the session", async () => {
    const { widget: w } = widget(`[{ url: "${base}/locked", username: admin, password: secret }]`);
    const memory = new Map<string, unknown>();
    logins.length = 0;
    expect((await run(w, memory)).clients[0]).toMatchObject({ ok: true });
    await run(w, memory);
    expect(logins).toEqual(["locked"]);
  });

  it("says why qBittorrent refused, in its own words", async () => {
    const reason = async (client: string) => {
      const data = await run(widget(`[{ name: Good, url: "${base}/open" }, ${client}]`).widget);
      return (data.clients[1] as { error: string }).error;
    };
    expect(await reason(`{ url: "${base}/locked", username: admin, password: wrong }`)).toBe("Username or password refused");
    expect(await reason(`{ url: "${base}/locked" }`)).toMatch(/^Needs a login/);
    expect(await reason(`{ url: "${base}/banned", username: a, password: b }`)).toBe("Banned this address after too many failed logins");
    expect(await reason(`{ url: "${base}/host" }`)).toBe("Answered 401: Unauthorized. Check Host header validation in the Web UI settings");
  });

  it("keeps a working client's numbers when another fails, and fails the tile when all do", async () => {
    const data = await run(widget(`[{ name: QB 4, url: "${base}/open" }, { name: QB 5, url: "${base}/host" }]`).widget);
    expect(data.down).toBe(9_001_000);
    expect(data.clients[1]).toMatchObject({ ok: false, name: "QB 5" });

    await expect(run(widget(`[{ name: QB 5, url: "${base}/host" }]`).widget)).rejects.toThrow(/^Answered 401/);
  });

  it("parses the commented example in config.example once uncommented", () => {
    const text = exampleWithWidget("qbittorrent");
    const result = parseConfig(text, { QB_PASSWORD: "p" });
    expect(result.ok && result.config.pages[0]!.widgets.some((w) => w.type === "qbittorrent")).toBe(true);
  });

  it("never sends a username or password to the screen", () => {
    const { client } = widget(`[{ url: "${base}/locked", username: admin, password: "\${QB_PASSWORD}" }, { url: "${base}/open", password: plain-pass }]`, {
      QB_PASSWORD: "env-pass",
    });
    const text = JSON.stringify(client);
    expect(text).not.toContain("env-pass");
    expect(text).not.toContain("plain-pass");
    expect(text).not.toContain("admin");
    expect(text).toContain(`${base}/locked`);
  });
});
