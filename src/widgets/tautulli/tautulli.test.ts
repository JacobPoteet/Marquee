import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseConfig } from "../../server/config.ts";
import { WidgetRuntime } from "../../server/runtime.ts";
import { createApp } from "../../server/app.ts";
import { EditGate } from "../../server/edit-gate.ts";
import { ConfigStore } from "../../server/store.ts";
import { exampleWithWidget } from "../example.ts";
import type { WidgetOf } from "../schemas.ts";
import { tautulliProvider } from "./provider.ts";
import type { TautulliData } from "./schema.ts";

// A fake Tautulli. It answers like the real one: 200 with result "error" for
// a bad key, and the payload under response.data.
let server: Server;
let base = "";
let sessions: unknown[] = [];
const calls: string[] = [];
const sizes: string[] = [];

beforeAll(async () => {
  server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://x");
    const cmd = url.searchParams.get("cmd") ?? "";
    calls.push(cmd);
    const reply = (data: unknown, result = "success", message?: string) =>
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ response: { result, message, data } }));
    if (url.searchParams.get("apikey") !== "good") return reply({}, "error", "Invalid apikey");
    if (cmd === "get_activity") return reply({ stream_count: String(sessions.length), sessions });
    if (cmd === "get_libraries")
      return reply([
        { section_type: "movie", count: "523" },
        { section_type: "show", count: "140" },
        { section_type: "show", count: "7" },
        { section_type: "artist", count: "90" },
      ]);
    if (cmd === "pms_image_proxy") {
      sizes.push(`${url.searchParams.get("width")}x${url.searchParams.get("height")}`);
      return response.writeHead(200, { "content-type": "image/jpeg" }).end(Buffer.from(`poster:${url.searchParams.get("img")}`));
    }
    reply({}, "error", "Unknown command");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterAll(() => {
  server.close();
});

const episode = {
  session_key: "7",
  media_type: "episode",
  title: "Pilot",
  grandparent_title: "The Long Valley",
  parent_media_index: "2",
  media_index: "4",
  friendly_name: "Sam",
  transcode_decision: "transcode",
  state: "playing",
  progress_percent: "40",
  thumb: "/library/metadata/11/thumb/1",
  grandparent_thumb: "/library/metadata/10/thumb/1",
};
const audiobook = { session_key: "9", media_type: "track", title: "Book One", original_title: "A. Writer", user: "jacob", state: "playing", progress_percent: 30, thumb: "/library/metadata/30/thumb/3" };
const movie = { session_key: "8", media_type: "movie", title: "Summer Field", year: 2024, user: "jacob", transcode_decision: "direct play", state: "paused", progress_percent: 85, thumb: "/library/metadata/20/thumb/2" };

function widget(extra = "", key = "good") {
  const result = parseConfig(`pages: [{ name: Home, widgets: [{ type: tautulli, url: "${base}", key: ${key}${extra} }] }]`, {});
  if (!result.ok) throw new Error(result.errors.join("; "));
  return { widget: result.config.pages[0]!.widgets[0] as WidgetOf<"tautulli">, client: result.clientConfig };
}

const signal = () => new AbortController().signal;

describe("tautulli provider", () => {
  it("reads nothing playing and what is ready, counting every movie and show library", async () => {
    sessions = [];
    const data = (await tautulliProvider.fetch(widget().widget, signal(), new Map())) as TautulliData;
    expect(data).toEqual({ streams: [], library: { movies: 523, shows: 147 } });
  });

  it("turns sessions into streams: show name and episode, who, how it plays, how far in", async () => {
    sessions = [episode, movie];
    const data = (await tautulliProvider.fetch(widget().widget, signal(), new Map())) as TautulliData;
    expect(data.streams).toEqual([
      { id: "7", title: "The Long Valley", detail: "S2 E4", user: "Sam", mode: "Transcode", paused: false, progress: 0.4, poster: expect.any(String) },
      { id: "8", title: "Summer Field", detail: "2024", user: "jacob", mode: "Direct play", paused: true, progress: 0.85, poster: expect.any(String) },
    ]);
  });

  it("marks a track's cover square and asks for a box both shapes fit", async () => {
    sessions = [audiobook, movie];
    const { widget: w } = widget();
    const memory = new Map<string, unknown>();
    const data = (await tautulliProvider.fetch(w, signal(), memory)) as TautulliData;
    expect(data.streams[0]).toMatchObject({ title: "Book One", detail: "A. Writer", square: true });
    expect(data.streams[1]!.square).toBeUndefined();
    sizes.length = 0;
    await tautulliProvider.asset!(w, data.streams[0]!.poster!, signal(), memory);
    expect(sizes).toEqual(["360x360"]);
  });

  it("reads the library list once per 15 minutes", async () => {
    sessions = [];
    const memory = new Map<string, unknown>();
    calls.length = 0;
    await tautulliProvider.fetch(widget().widget, signal(), memory);
    await tautulliProvider.fetch(widget().widget, signal(), memory);
    expect(calls.filter((c) => c === "get_libraries")).toHaveLength(1);
    expect(calls.filter((c) => c === "get_activity")).toHaveLength(2);
  });

  it("names a refused key", async () => {
    await expect(tautulliProvider.fetch(widget("", "bad").widget, signal(), new Map())).rejects.toThrow("API key refused");
  });

  it("fetches a playing stream's poster, the show's for an episode, and refuses any other name", async () => {
    sessions = [episode];
    const { widget: w } = widget();
    const memory = new Map<string, unknown>();
    const data = (await tautulliProvider.fetch(w, signal(), memory)) as TautulliData;
    const poster = await tautulliProvider.asset!(w, data.streams[0]!.poster!, signal(), memory);
    expect(poster?.type).toBe("image/jpeg");
    expect(Buffer.from(poster!.body).toString()).toBe("poster:/library/metadata/10/thumb/1");

    const other = Buffer.from("/library/metadata/99/thumb/1").toString("base64url");
    expect(await tautulliProvider.asset!(w, other, signal(), memory)).toBeNull();
  });

  it("serves posters through the app without the API key reaching the screen", async () => {
    sessions = [episode];
    const text = `pages: [{ name: Home, widgets: [{ type: tautulli, url: "${base}", key: good, every: 60 }] }]`;
    const { writeFileSync, mkdtempSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { tmpdir } = await import("node:os");
    const path = join(mkdtempSync(join(tmpdir(), "marquee-")), "dashboard.yaml");
    writeFileSync(path, text);
    const store = new ConfigStore(path, {});
    await store.reload();
    const runtime = new WidgetRuntime({ tautulli: tautulliProvider });
    runtime.apply(store.config);
    await new Promise((resolve) => setTimeout(resolve, 200));
    const app = createApp({ store, gate: new EditGate(undefined), runtime, version: "test", clientRoot: null });

    const config = await (await app.request("/api/config")).text();
    expect(config).not.toContain("good");
    const poster = (runtime.states["0.tautulli"]!.data as TautulliData).streams[0]!.poster!;
    const response = await app.request(`/api/widgets/0.tautulli/assets/${poster}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect((await app.request("/api/widgets/0.tautulli/assets/bm9wZQ")).status).toBe(404);
    expect((await app.request(`/api/widgets/9.9/assets/${poster}`)).status).toBe(404);
    runtime.close();
    store.close();
  });

  it("parses the commented example in config.example once uncommented", () => {
    const result = parseConfig(exampleWithWidget("tautulli"), { TAUTULLI_KEY: "k" });
    expect(result.ok && result.config.pages[0]!.widgets.some((w) => w.type === "tautulli")).toBe(true);
  });
});
