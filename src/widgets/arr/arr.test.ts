import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseConfig } from "../../server/config.ts";
import { exampleWithWidget } from "../example.ts";
import { providers } from "../providers.ts";
import type { WidgetOf } from "../schemas.ts";
import { arrProvider } from "./provider.ts";
import type { ArrData } from "./schema.ts";

// A fake Sonarr, Radarr and Prowlarr on one port, told apart by path prefix.
let server: Server;
let base = "";
const hits: string[] = [];
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString();

beforeAll(async () => {
  server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://x");
    const [, app, ...rest] = url.pathname.split("/");
    const path = rest.join("/");
    hits.push(`${app} ${path}`);
    if (request.headers["x-api-key"] !== `${app}-key`) return response.writeHead(401).end();
    const json = (body: unknown) => response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (app === "sonarr" && path === "api/v3/series") return json([{}, {}, {}]);
    if (app === "radarr" && path === "api/v3/movie") return json([{}, {}]);
    if (path === "api/v3/wanted/missing") return json({ totalRecords: app === "sonarr" ? 4 : 1 });
    if (path === "api/v3/queue/status") return json({ totalCount: app === "sonarr" ? 2 : 0 });
    if (app === "sonarr" && path === "api/v3/calendar")
      return json([
        { seasonNumber: 3, episodeNumber: 7, airDateUtc: day(2), hasFile: false, series: { title: "Later Show" } },
        { seasonNumber: 1, episodeNumber: 1, airDateUtc: day(1), hasFile: false, series: { title: "Sooner Show" } },
        { seasonNumber: 1, episodeNumber: 2, airDateUtc: day(1), hasFile: true, series: { title: "Already Got" } },
      ]);
    if (app === "radarr" && path === "api/v3/calendar")
      return json([{ title: "A Film", hasFile: false, inCinemas: day(-30), digitalRelease: day(3) }]);
    if (app === "sonarr" && path === "api/v3/history/since" && url.searchParams.get("eventType") === "3")
      return json([
        { date: minutesAgo(4), series: { title: "New Show" }, episode: { seasonNumber: 2, episodeNumber: 5 } },
        { date: minutesAgo(5), series: { title: "New Show" }, episode: { seasonNumber: 2, episodeNumber: 5 } },
      ]);
    if (app === "radarr" && path === "api/v3/history/since") return json([{ date: minutesAgo(2), movie: { title: "Fresh Film", year: 2026 } }]);
    if (app === "prowlarr" && path === "api/v1/indexerstats")
      return json({ indexers: [{ numberOfGrabs: 5, numberOfQueries: 40, numberOfFailedQueries: 1 }, { numberOfGrabs: 2, numberOfQueries: 9 }] });
    response.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterAll(() => {
  server.close();
});

function widget(apps: string, env: Record<string, string> = {}) {
  const result = parseConfig(`pages: [{ name: Home, widgets: [{ type: arr, ${apps} }] }]`, env);
  if (!result.ok) throw new Error(result.errors.join("; "));
  return { widget: result.config.pages[0]!.widgets[0] as WidgetOf<"arr">, client: result.clientConfig };
}

const all = () =>
  `sonarr: { url: "${base}/sonarr", key: sonarr-key }, radarr: { url: "${base}/radarr", key: radarr-key }, prowlarr: { url: "${base}/prowlarr", key: prowlarr-key }`;

describe("arr provider", () => {
  it("reads the counts and the calendars, soonest first, skipping what is already downloaded", async () => {
    const { widget: arr } = widget(all());
    const data = (await arrProvider.fetch(arr, new AbortController().signal, new Map())) as ArrData;

    expect(data.sonarr).toEqual({ ok: true, series: 3, missing: 4, queued: 2 });
    expect(data.radarr).toEqual({ ok: true, movies: 2, missing: 1, queued: 0 });
    expect(data.prowlarr).toEqual({ ok: true, grabs: 7, queries: 49, failures: 1 });
    expect(data.upcoming.map((u) => `${u.title} ${u.detail}`)).toEqual(["Sooner Show S1 E1", "Later Show S3 E7", "A Film Digital release"]);
  });

  it("lists what was just imported, newest first, once per episode, and grows while it is new", async () => {
    const { widget: arr } = widget(all());
    const data = (await arrProvider.fetch(arr, new AbortController().signal, new Map())) as ArrData;
    expect(data.added?.map((a) => `${a.title} ${a.detail}`)).toEqual(["Fresh Film 2026", "New Show S2 E5"]);
    const level = arrProvider.activity!.level;
    expect(level(arr, data, Date.now())).toBe("active");
    expect(level(arr, data, Date.now() + 31 * 60_000)).toBe("quiet");
    // On standby an import is news, for as long as it is new.
    const standby = { ...arr, show: "standby" as const };
    expect(level(standby, data, Date.now())).toBe("quiet");
    expect(arrProvider.news!(standby, data, Date.now())).toHaveLength(2);
    expect(arrProvider.news!(standby, data, Date.now() + 31 * 60_000)).toEqual([]);
  });

  it("reads the big lists once per 15 minutes", async () => {
    const { widget: arr } = widget(all());
    const memory = new Map<string, unknown>();
    hits.length = 0;
    await arrProvider.fetch(arr, new AbortController().signal, memory);
    await arrProvider.fetch(arr, new AbortController().signal, memory);
    expect(hits.filter((h) => h === "sonarr api/v3/series")).toHaveLength(1);
    expect(hits.filter((h) => h === "sonarr api/v3/queue/status")).toHaveLength(2);
  });

  it("reports a refused key on its own app and keeps the others", async () => {
    const { widget: arr } = widget(all().replace("radarr-key", "wrong"));
    const data = (await arrProvider.fetch(arr, new AbortController().signal, new Map())) as ArrData;
    expect(data.radarr).toEqual({ ok: false, error: "API key refused" });
    expect(data.sonarr).toMatchObject({ ok: true });
  });

  it("fails the whole tile when every app fails", async () => {
    const closed = createServer();
    await new Promise<void>((resolve) => closed.listen(0, "127.0.0.1", resolve));
    const port = (closed.address() as { port: number }).port;
    await new Promise((resolve) => closed.close(resolve));
    const { widget: arr } = widget(`sonarr: { url: "http://127.0.0.1:${port}", key: k }`);
    await expect(arrProvider.fetch(arr, new AbortController().signal, new Map())).rejects.toThrow("Refused the connection");
  });

  it("never sends an API key to the screen, written plainly or as ${NAME}", () => {
    const { client } = widget(`sonarr: { url: "${base}/sonarr", key: plain-secret }, radarr: { url: "${base}/radarr", key: "\${RADARR_KEY}" }`, {
      RADARR_KEY: "env-secret",
    });
    expect(providers.arr?.secret).toContain("sonarr.key");
    const text = JSON.stringify(client);
    expect(text).not.toContain("plain-secret");
    expect(text).not.toContain("env-secret");
    expect(text).toContain(`${base}/sonarr`);
  });

  it("parses the commented example in config.example once uncommented", () => {
    const text = exampleWithWidget("arr");
    const result = parseConfig(text, { SONARR_KEY: "s", RADARR_KEY: "r", PROWLARR_KEY: "p" });
    expect(result.ok && result.config.pages[0]!.widgets.some((w) => w.type === "arr")).toBe(true);
  });

  it("needs at least one app", () => {
    expect(parseConfig(`pages: [{ name: Home, widgets: [{ type: arr }] }]`, {}).ok).toBe(false);
  });
});

describe("the daily page's look back", () => {
  it("counts what each title brought in, inside the night only", async () => {
    const result = parseConfig(`pages: [{ name: Home, widgets: [{ type: arr, sonarr: { url: "${base}/sonarr", key: sonarr-key }, radarr: { url: "${base}/radarr", key: radarr-key } }] }]`, {});
    if (!result.ok) throw new Error(result.errors.join("; "));
    const widget = result.config.pages[0]!.widgets[0] as WidgetOf<"arr">;
    const ask = (until: number) => arrProvider.recap!(widget, { since: Date.now() - 3_600_000, until, data: undefined, memory: new Map(), signal: new AbortController().signal });
    expect(await ask(Date.now())).toEqual([
      { kind: "added", title: "New Show", app: "sonarr", count: 1 },
      { kind: "added", title: "Fresh Film", app: "radarr", count: 1 },
    ]);
    expect(await ask(Date.now() - 30 * 60_000)).toEqual([]);
  });
});
