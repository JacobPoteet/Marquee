import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:https";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseConfig } from "../../server/config.ts";
import { exampleWithWidget } from "../example.ts";
import type { WidgetOf } from "../schemas.ts";
import { proxmoxProvider, summarise } from "./provider.ts";

// A fake Proxmox over HTTPS with a self-signed certificate, as a real one
// usually has. The token marquee@pve!wall=good may read; ro@pve!x=good gets 403.
const GiB = 1024 ** 3;
const resources = [
  { type: "node", node: "pve", status: "online", cpu: 0.5, maxcpu: 12, mem: 24 * GiB, maxmem: 32 * GiB },
  { type: "node", node: "pve2", status: "online", cpu: 0.2, maxcpu: 4, mem: 4 * GiB, maxmem: 16 * GiB },
  { type: "node", node: "pve3", status: "offline", maxcpu: 4, maxmem: 8 * GiB },
  { type: "qemu", node: "pve", status: "running" },
  { type: "qemu", node: "pve", status: "stopped" },
  { type: "lxc", node: "pve2", status: "running" },
  { type: "qemu", node: "pve", status: "stopped", template: 1 },
  { type: "storage", node: "pve", storage: "local-lvm", status: "available", disk: 400 * GiB, maxdisk: 500 * GiB },
  { type: "storage", node: "pve", storage: "nas", status: "available", shared: 1, disk: 1000 * GiB, maxdisk: 4000 * GiB },
  { type: "storage", node: "pve2", storage: "nas", status: "available", shared: 1, disk: 1000 * GiB, maxdisk: 4000 * GiB },
  { type: "storage", node: "pve3", storage: "local", status: "unknown" },
];

let server: Server;
let base = "";

beforeAll(async () => {
  const dir = new URL("./fixtures/", import.meta.url);
  server = createServer({ key: readFileSync(new URL("test-key.pem", dir)), cert: readFileSync(new URL("test-cert.pem", dir)) }, (request, response) => {
    const auth = request.headers.authorization;
    if (auth === "PVEAPIToken=ro@pve!x=good") return response.writeHead(403, "Permission check failed").end();
    if (auth !== "PVEAPIToken=marquee@pve!wall=good") return response.writeHead(401, "invalid token value!").end();
    if (request.url === "/api2/json/cluster/resources") {
      return response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: resources }));
    }
    response.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `https://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterAll(() => {
  server.close();
});

function widget(fields: string) {
  const result = parseConfig(`pages: [{ name: Home, widgets: [{ type: proxmox, url: "${base}", ${fields} }] }]`, { PVE_SECRET: "good" });
  if (!result.ok) throw new Error(result.errors.join("; "));
  return { widget: result.config.pages[0]!.widgets[0] as WidgetOf<"proxmox">, client: result.clientConfig };
}

const run = (w: WidgetOf<"proxmox">) => proxmoxProvider.fetch(w, new AbortController().signal, new Map());

describe("summarise", () => {
  it("weights CPU by cores, sums memory of online nodes, counts guests without templates", () => {
    const data = summarise(resources);
    expect(data.cpu).toBeCloseTo((0.5 * 12 + 0.2 * 4) / 16);
    expect(data.memory).toEqual({ used: 28 * GiB, total: 48 * GiB });
    expect(data.guests).toEqual({ running: 2, stopped: 1 });
    expect(data.nodes.map((n) => [n.name, n.online])).toEqual([
      ["pve", true],
      ["pve2", true],
      ["pve3", false],
    ]);
  });

  it("picks the fullest storage, counts a shared one once, or takes the one named", () => {
    expect(summarise(resources).storage).toEqual({ name: "local-lvm", used: 400 * GiB, total: 500 * GiB });
    expect(summarise(resources, "nas").storage).toEqual({ name: "nas", used: 1000 * GiB, total: 4000 * GiB });
    expect(summarise(resources, "missing").storage).toBeNull();
  });
});

describe("proxmox provider", () => {
  it("reads a self-signed Proxmox when verify_tls is off, the default", async () => {
    const data = await run(widget(`token_id: "marquee@pve!wall", token_secret: "\${PVE_SECRET}"`).widget);
    expect(data).toMatchObject({ guests: { running: 2, stopped: 1 } });
  });

  it("names a self-signed certificate when verify_tls is on, a refused token and a token without rights", async () => {
    await expect(run(widget(`token_id: "marquee@pve!wall", token_secret: good, verify_tls: true`).widget)).rejects.toThrow(/^Self-signed certificate/);
    await expect(run(widget(`token_id: "marquee@pve!wall", token_secret: bad`).widget)).rejects.toThrow(/^Token refused/);
    await expect(run(widget(`token_id: "ro@pve!x", token_secret: good`).widget)).rejects.toThrow(/^Token lacks permission/);
  });

  it("refuses a token id without user, realm and name", () => {
    const result = parseConfig(`pages: [{ name: Home, widgets: [{ type: proxmox, url: "${base}", token_id: wall, token_secret: s }] }]`, {});
    expect(result.ok).toBe(false);
  });

  it("never sends the token to the screen", () => {
    const text = JSON.stringify(widget(`token_id: "marquee@pve!wall", token_secret: plain-secret`).client);
    expect(text).not.toContain("plain-secret");
    expect(text).not.toContain("marquee@pve");
  });

  it("parses the commented example in config.example once uncommented", () => {
    const result = parseConfig(exampleWithWidget("proxmox"), { PROXMOX_TOKEN_SECRET: "s" });
    expect(result.ok && result.config.pages[0]!.widgets.some((w) => w.type === "proxmox")).toBe(true);
  });
});
