import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { homebridgeProvider } from "./homebridge/provider.ts";
import { piholeProvider } from "./pihole/provider.ts";
import type { Provider } from "./provider.ts";
import { protectProvider } from "./protect/provider.ts";
import { proxmoxProvider } from "./proxmox/provider.ts";

// A service that restarts half way through its answer: the headers and some
// of the body arrive, and then the line drops.
let server: Server;
let url = "";

beforeAll(async () => {
  server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "application/json", "content-length": 5000 });
    response.write('{"data":[');
    setTimeout(() => response.socket?.destroy(), 30);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterAll(() => {
  server.close();
});

describe("a line that drops part way through an answer", () => {
  it.each<[string, Provider, object]>([
    ["homebridge", homebridgeProvider as Provider, { verify_tls: false }],
    ["proxmox", proxmoxProvider as Provider, { verify_tls: false, token_id: "a@pve!b", token_secret: "c" }],
    ["protect", protectProvider as Provider, { verify_tls: false, key: "k", hide: [], motion: "smart", every: 10 }],
    ["pihole", piholeProvider as Provider, { password: "p" }],
  ])("is a failed check for %s, not one that never ends", async (_name, provider, fields) => {
    const answer = provider.fetch({ url, ...fields } as never, new AbortController().signal, new Map());
    await expect(Promise.race([answer, new Promise((resolve) => setTimeout(() => resolve("still waiting"), 1500))])).rejects.toThrow();
  });
});
