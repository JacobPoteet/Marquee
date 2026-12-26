import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { Duplex } from "node:stream";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { parseConfig } from "../../server/config.ts";
import { exampleWithWidget } from "../example.ts";
import type { WidgetOf } from "../schemas.ts";
import { Feed, kindOf, level, RING_MS } from "./events.ts";
import { protectProvider } from "./provider.ts";
import type { ProtectData } from "./schema.ts";
import { openSocket } from "./socket.ts";

// A fake UniFi console: the Integration API's camera list and snapshots, and
// its event socket, all behind the key "k3y".
let server: Server;
let base = "";
let sockets: Duplex[] = [];
let pongs: Buffer[] = [];
const snapshots: string[] = [];
const hdAsked: string[] = [];
let cameras: unknown[] = [];

const API = "/proxy/protect/integration/v1/";

beforeAll(async () => {
  server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://x");
    if (request.headers["x-api-key"] !== "k3y") return response.writeHead(401).end(JSON.stringify({ error: "Unauthorized" }));
    if (url.pathname === `${API}cameras`) return response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(cameras));
    const shot = url.pathname.match(/cameras\/(\w+)\/snapshot$/);
    // Like Protect, refuse full HD from a camera without it.
    if (shot && url.searchParams.get("highQuality") === "true" && shot[1] === "c4") return response.writeHead(400).end(JSON.stringify({ error: "Camera does not support full HD snapshot" }));
    if (shot) {
      snapshots.push(shot[1]!);
      if (url.searchParams.get("highQuality") === "true") hdAsked.push(shot[1]!);
      return response.writeHead(200, { "content-type": "image/jpeg" }).end(`jpeg of ${shot[1]} #${snapshots.length}`);
    }
    response.writeHead(404).end();
  });
  server.on("upgrade", (request, socket) => {
    if (request.url !== `${API}subscribe/events` || request.headers["x-api-key"] !== "k3y") {
      socket.end("HTTP/1.1 401 Unauthorized\r\ncontent-length: 0\r\n\r\n");
      return;
    }
    const accept = createHash("sha1").update(`${request.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\nsec-websocket-accept: ${accept}\r\n\r\n`);
    socket.on("data", (chunk: Buffer) => {
      // A client frame is masked; unmask a pong to check its payload.
      if ((chunk[0]! & 0x0f) === 0xa) {
        const length = chunk[1]! & 0x7f;
        const mask = chunk.subarray(2, 6);
        pongs.push(Buffer.from(chunk.subarray(6, 6 + length).map((byte, i) => byte ^ mask[i % 4]!)));
      }
    });
    sockets.push(socket);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterEach(() => {
  for (const socket of sockets) socket.destroy();
  sockets = [];
  pongs = [];
});

afterAll(() => {
  server.close();
});

// A frame from the server, unmasked.
function frame(opcode: number, payload: string | Buffer, fin = true): Buffer {
  const body = Buffer.from(payload);
  const head = body.length < 126 ? Buffer.from([(fin ? 0x80 : 0) | opcode, body.length]) : Buffer.from([(fin ? 0x80 : 0) | opcode, 126, body.length >> 8, body.length & 0xff]);
  return Buffer.concat([head, body]);
}

function widget(fields: string, key = "k3y") {
  const result = parseConfig(`pages: [{ name: Home, widgets: [{ type: protect, url: "${base}", key: "\${PROTECT_KEY}", ${fields} }] }]`, { PROTECT_KEY: key });
  if (!result.ok) throw new Error(result.errors.join("; "));
  return { widget: result.config.pages[0]!.widgets[0] as WidgetOf<"protect">, client: result.clientConfig };
}

const run = async (w: WidgetOf<"protect">, memory: Map<string, unknown>) => (await protectProvider.fetch(w, new AbortController().signal, memory)) as ProtectData;

const waitFor = async (check: () => boolean) => {
  for (let i = 0; i < 200 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 5));
  if (!check()) throw new Error("Timed out");
};

describe("protect provider", () => {
  it("lists cameras by name, takes a snapshot of each online one, and serves it to the tile", async () => {
    cameras = [
      { id: "c2", name: "Driveway", state: "CONNECTED", featureFlags: { supportFullHdSnapshot: true } },
      { id: "c1", name: "Backyard", state: "CONNECTED" },
      { id: "c3", name: "Garage", state: "DISCONNECTED" },
      { id: "c4", name: "Nursery", state: "CONNECTED", featureFlags: { supportFullHdSnapshot: false } },
      { id: "../x", name: "Odd", state: "CONNECTED" },
    ];
    const { widget: w, client } = widget("hide: [garage]");
    expect(JSON.stringify(client)).not.toContain("k3y");
    const memory = new Map<string, unknown>();
    const data = await run(w, memory);
    expect(data.cameras.map((c) => [c.name, c.online])).toEqual([
      ["Backyard", true],
      ["Driveway", true],
      ["Nursery", true],
    ]);
    // Full HD only from the camera that has it, so the one without still shows.
    expect(data.cameras.every((c) => c.snapshot)).toBe(true);
    expect(hdAsked).toEqual(["c2"]);
    // A still wall's spotlight rotates the big frame, so it needs two cameras.
    expect(protectProvider.spotlight!.has(w, data, memory, 0)).toBe(true);
    expect(protectProvider.spotlight!.has(w, { ...data, cameras: data.cameras.slice(0, 1) }, memory, 0)).toBe(false);
    expect(data.featured).toBe("c1");
    const asset = await protectProvider.asset!(w, data.cameras[0]!.snapshot!, new AbortController().signal, memory);
    expect(asset?.type).toBe("image/jpeg");
    expect(Buffer.from(asset!.body).toString()).toMatch(/^jpeg of c1/);
    expect(await protectProvider.asset!(w, "c9-1.jpg", new AbortController().signal, memory)).toBeNull();

    // A second check soon after keeps the snapshots it has.
    const before = snapshots.length;
    const again = await run(w, memory);
    expect(snapshots.length).toBe(before);
    expect(again.cameras[0]!.snapshot).toBe(data.cameras[0]!.snapshot);
  });

  it("shows only the cameras named, in that order", async () => {
    cameras = [
      { id: "c1", name: "Backyard", state: "CONNECTED" },
      { id: "c2", name: "Driveway", state: "CONNECTED" },
    ];
    const data = await run(widget("cameras: [Driveway, backyard, Attic]").widget, new Map());
    expect(data.cameras.map((c) => c.name)).toEqual(["Driveway", "Backyard"]);
  });

  it("says what to do when the key is refused", async () => {
    await expect(run(widget("", "wrong").widget, new Map())).rejects.toThrow(/refused the API key.*Integrations/);
  });

  it("hears a ring over the event socket, wakes the tile, and features the doorbell", async () => {
    cameras = [
      { id: "c1", name: "Backyard", state: "CONNECTED" },
      { id: "c2", name: "Front Door", state: "CONNECTED" },
    ];
    const { widget: w } = widget("");
    const memory = new Map<string, unknown>();
    const stop = new AbortController();
    let wakes = 0;
    protectProvider.listen!(w, { signal: stop.signal, memory, wake: () => wakes++ });
    await waitFor(() => sockets.length === 1);
    await waitFor(() => (memory.get("feed") as Feed).connected);

    // Plain motion does not count under `motion: smart`, and a ping is answered.
    sockets[0]!.write(frame(0x1, JSON.stringify({ type: "add", item: { id: "e1", modelKey: "event", type: "motion", start: Date.now(), end: null, device: "c1" } })));
    sockets[0]!.write(frame(0x9, "hi"));
    await waitFor(() => pongs.length === 1);
    expect(pongs[0]!.toString()).toBe("hi");
    expect(wakes).toBe(0);

    // A ring, sent in two fragments.
    const ring = JSON.stringify({ type: "add", item: { id: "e2", modelKey: "event", type: "ring", start: Date.now(), end: null, device: "c2" } });
    sockets[0]!.write(Buffer.concat([frame(0x1, ring.slice(0, 20), false), frame(0x0, ring.slice(20))]));
    await waitFor(() => wakes === 1);

    const data = await run(w, memory);
    expect(data.featured).toBe("c2");
    expect(data.cameras.find((c) => c.id === "c2")?.event?.kind).toBe("ring");
    expect(data.cameras.find((c) => c.id === "c1")?.event).toBeUndefined();
    expect(level(data, Date.now())).toBe("alert");
    expect(level(data, Date.now() + RING_MS + 1000)).toBe("quiet");
    // While it holds the tile, snapshots come every few seconds.
    expect(protectProvider.next!(w, data)).toBe(4000);

    stop.abort();
    await waitFor(() => !(memory.get("feed") as Feed).connected);
  });

  it("parses the example once its block is uncommented", () => {
    const result = parseConfig(exampleWithWidget("protect"), { PROTECT_KEY: "k" });
    expect(result.ok).toBe(true);
  });
});

describe("protect events", () => {
  it("counts what `motion` asks for", () => {
    const person = { type: "smartDetectZone", kinds: ["person"] };
    const motion = { type: "motion", kinds: [] };
    expect(kindOf(person, "smart")).toBe("person");
    expect(kindOf(motion, "smart")).toBeNull();
    expect(kindOf(motion, "all")).toBe("motion");
    expect(kindOf({ type: "smartDetectLine", kinds: ["licensePlate"] }, "smart")).toBe("vehicle");
    expect(kindOf(person, "off")).toBeNull();
    expect(kindOf({ type: "ring", kinds: [] }, "off")).toBe("ring");
  });

  it("keeps a detection busy while it lasts and a minute after, and learns what it was", () => {
    const feed = new Feed();
    const t = Date.parse("2026-12-15T12:00:00Z");
    const send = (type: string, item: object) => feed.take(JSON.stringify({ type, item: { modelKey: "event", ...item } }), "smart", t);
    // Motion first, then Protect learns it was a person: that wakes the tile.
    expect(send("add", { id: "e1", type: "smartDetectZone", start: t, end: null, device: "c1", smartDetectTypes: [] })).toBe(false);
    expect(send("update", { id: "e1", smartDetectTypes: ["person"] })).toBe(true);
    const data = (now: number): ProtectData => ({ cameras: [{ id: "c1", name: "Driveway", online: true, snapshot: null, event: feed.latest("smart", now).get("c1")! }], featured: "c1" });
    expect(data(t).cameras[0]!.event).toEqual({ kind: "person", start: "2026-12-15T12:00:00.000Z" });
    expect(level(data(t), t + 5 * 60_000)).toBe("active");

    send("update", { id: "e1", end: t + 20_000 });
    expect(level(data(t), t + 50_000)).toBe("active");
    expect(level(data(t), t + 90_000)).toBe("quiet");
    // Half an hour on, it is forgotten.
    expect(feed.latest("smart", t + 31 * 60_000).size).toBe(0);
  });

  it("keeps the night's rings long after the tile has let them go", () => {
    const feed = new Feed();
    const ring = Date.UTC(2026, 0, 12, 2);
    feed.take(JSON.stringify({ type: "add", item: { id: "r1", modelKey: "event", type: "ring", device: "door", start: ring, end: ring } }), "off", ring);
    feed.take(JSON.stringify({ type: "add", item: { id: "m1", modelKey: "event", type: "motion", device: "door", start: ring, end: ring } }), "all", ring);
    const morning = ring + 6 * 3_600_000;
    expect(feed.latest("smart", morning).size).toBe(0);
    expect(feed.rings(ring - 1, morning)).toEqual([{ camera: "door", at: ring }]);
    expect(feed.rings(ring + 1, morning)).toEqual([]);
    feed.latest("smart", ring + 25 * 3_600_000);
    expect(feed.rings(0, Infinity)).toEqual([]);
  });

  it("reports a refused socket and closes cleanly when stopped", async () => {
    const reasons: string[] = [];
    openSocket(new URL(`${base}${API}subscribe/events`), { headers: { "x-api-key": "no" }, rejectUnauthorized: false, signal: new AbortController().signal, onMessage: () => {}, onClose: (r) => reasons.push(r) });
    await waitFor(() => reasons.length === 1);
    expect(reasons[0]).toBe("Answered 401");
  });
});
