import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { streamSSE } from "hono/streaming";
import { serveStatic } from "@hono/node-server/serve-static";
import { getConnInfo } from "@hono/node-server/conninfo";
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import { listPhotos, readManifest, readPhoto } from "./backgrounds.ts";
import { applyWallpaperEdit, wallpaperEdit } from "./wallpapers.ts";
import { applyDailyEdit, Daily, MAX_BOOK } from "./daily.ts";
import { addable, applyWidgetEdit, pageFields, widgetEdit } from "./fields.ts";
import { applyBookmarkEdit, bookmarkEdit } from "../widgets/bookmarks/edit.ts";
import { applyStockEdit, stockEdit } from "../widgets/stocks/edit.ts";
import { applyTeamEdit, teamEdit } from "../widgets/sports/edit.ts";
import { lookupTeam } from "../widgets/sports/espn.ts";
import { yahooQuote } from "../widgets/stocks/yahoo.ts";
import { Habits } from "./habits.ts";
import { isLoopback, type EditGate } from "./edit-gate.ts";
import { DayOneError } from "./dayone.ts";
import { Entries } from "./entries.ts";
import { Journal } from "./journal.ts";
import type { WidgetRuntime } from "./runtime.ts";
import { FaviconCache } from "./favicons.ts";
import { IconCache } from "./icons.ts";
import { fetchPreview } from "./preview.ts";
import { dailySettings, isDay } from "../shared/daily.ts";
import { dayOp, draftOp } from "../shared/journal.ts";
import { habitOp } from "../widgets/habits/schema.ts";
import { keyOp, setupOp, type Setup } from "./setup.ts";
import { pageReport, type Faults } from "./faults.ts";
import type { ConfigStore } from "./store.ts";

export type AppOptions = {
  store: ConfigStore;
  gate: EditGate;
  runtime: WidgetRuntime;
  icons?: IconCache;
  favicons?: FaviconCache;
  daily?: Daily;
  habits?: Habits;
  journal?: Journal;
  entries?: Entries;
  // Left out, as in a test, there is nothing to set up from here.
  setup?: Setup;
  faults?: Faults;
  // Whether .env has a name, for the keys of a widget added from the wall.
  held?: (name: string) => boolean;
  // Whether only this machine can reach the server, as in the desktop app
  // until .env opens it to the network.
  private?: boolean;
  version: string;
  // Folder holding the built client. Null in dev, where Vite serves it.
  clientRoot: string | null;
};

export function createApp({ store, gate, runtime, icons = new IconCache(), favicons = new FaviconCache(), daily = new Daily(store), habits = new Habits(store), journal = new Journal(store, daily), entries = new Entries(store), setup, faults, held = () => false, private: onlyHere = false, version, clientRoot }: AppOptions): Hono {
  const app = new Hono();
  const build = buildId(clientRoot);
  const built = builtAt(clientRoot);

  // The desktop app lets this machine edit with no code, and a page from any
  // other site open here sends its requests from this machine too. Browsers
  // say where a request came from, so a change from another site stops here.
  app.use("/api/*", async (c, next) => {
    const site = c.req.header("sec-fetch-site");
    if (c.req.method !== "GET" && c.req.method !== "HEAD" && site !== undefined && site !== "same-origin" && site !== "none") return c.json({ error: "Changes only come from the wall's own page" }, 403);
    await next();
  });

  // Another site can point its own name at this address, and a browser then
  // takes its page for the wall's. When only this machine should see the wall,
  // a request under any other name gets nothing.
  if (onlyHere) {
    app.use("/api/*", async (c, next) => {
      if (!byOwnName(c)) return c.json({ error: "Open the wall at http://localhost, or set HOST in .env to use another name" }, 403);
      await next();
    });
  }

  app.get("/api/health", (c) => c.json({ ok: true, version, build, built }));

  app.get("/api/config", (c) => c.json(store.state));

  // Background photos from the folder named in the config. Read on each
  // request, so a photo dropped into the folder joins the rotation without a restart.
  const photoFolder = () => {
    const folder = store.config?.background?.folder;
    return folder ? resolve(store.dir, folder) : null;
  };

  app.get("/api/backgrounds", async (c) => {
    const folder = photoFolder();
    const names = folder ? await listPhotos(folder) : [];
    return c.json(names.map((name) => `/api/backgrounds/${encodeURIComponent(name)}`));
  });

  app.get("/api/backgrounds/:name", async (c) => {
    const folder = photoFolder();
    const photo = folder ? await readPhoto(folder, c.req.param("name")) : null;
    if (!photo) return c.notFound();
    return c.body(photo.body, 200, { "content-type": photo.type, "cache-control": "public, max-age=3600" });
  });

  // A dynamic wallpaper made by `npm run wallpaper`: its frames and their
  // phases from wallpaper.json, then each frame by file name.
  const wallpaperFolder = (name: string) => {
    const folder = store.config?.background?.wallpapers.find((wallpaper) => wallpaper.name === name)?.folder;
    return folder ? resolve(store.dir, folder) : null;
  };

  app.get("/api/wallpapers/:name", async (c) => {
    const name = c.req.param("name");
    const folder = wallpaperFolder(name);
    const manifest = folder ? await readManifest(folder) : null;
    if (!manifest) return c.notFound();
    const base = `/api/wallpapers/${encodeURIComponent(name)}`;
    return c.json({
      frames: manifest.frames.map((frame) => ({
        src: `${base}/${encodeURIComponent(frame.file)}`,
        ...(frame.thumb ? { thumb: `${base}/${encodeURIComponent(frame.thumb)}` } : {}),
        phase: frame.phase,
      })),
      light: manifest.light,
      dark: manifest.dark,
    });
  });

  app.get("/api/wallpapers/:name/:file", async (c) => {
    const folder = wallpaperFolder(c.req.param("name"));
    const photo = folder ? await readPhoto(folder, c.req.param("file")) : null;
    if (!photo) return c.notFound();
    return c.body(photo.body, 200, { "content-type": photo.type, "cache-control": "public, max-age=86400" });
  });

  // A file a widget's tile shows, such as a Plex poster, fetched by the
  // widget's provider with credentials the screen never sees.
  app.get("/api/widgets/:id/assets/:name", async (c) => {
    const asset = await runtime.asset(c.req.param("id"), c.req.param("name")).catch(() => null);
    if (!asset) return c.notFound();
    return c.body(asset.body, 200, {
      "content-type": asset.type,
      "cache-control": "public, max-age=86400",
      "content-security-policy": "default-src 'none'",
      "x-content-type-options": "nosniff",
    });
  });

  // A dashboard-icons icon by name. The CSP stops an SVG opened on its own
  // from running script on Marquee's origin.
  app.get("/api/icons/:name", async (c) => {
    const icon = await icons.get(c.req.param("name"));
    if (!icon) return c.notFound();
    return c.body(icon.body, 200, {
      "content-type": icon.type,
      "cache-control": "public, max-age=604800",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
      "x-content-type-options": "nosniff",
    });
  });

  // A bookmark's own favicon, fetched from its site. Only a URL that is a
  // bookmark on the wall is fetched, so the route cannot be used to make the
  // server visit anywhere else.
  app.get("/api/favicon", async (c) => {
    const url = c.req.query("url") ?? "";
    const known = store.config?.pages.some((page) =>
      page.widgets.some((widget) => widget.type === "bookmarks" && widget.groups.some((group) => group.links.some((link) => link.url === url))),
    );
    if (!known) return c.notFound();
    const icon = await favicons.get(url);
    if (!icon) return c.notFound();
    return c.body(icon.body, 200, {
      "content-type": icon.type,
      "cache-control": "public, max-age=86400",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
      "x-content-type-options": "nosniff",
    });
  });

  // One stream per open screen. On connect it carries the config and every
  // widget's latest data; after that, a `config` event on each reload and a
  // `widget` event whenever one widget's data changes.
  app.get("/api/events", (c) =>
    streamSSE(c, async (stream) => {
      // Which client build this server serves. A screen still running an
      // older one reloads, so an upgrade reaches a wall nobody touches.
      await stream.writeSSE({ event: "hello", data: JSON.stringify({ build }) });
      const unsubscribeConfig = store.subscribe((state) => {
        void stream.writeSSE({ event: "config", data: JSON.stringify(state) });
        // Whole, so a widget that changed or went leaves none of its old data.
        void stream.writeSSE({ event: "widgets", data: JSON.stringify(runtime.states) });
      });
      const unsubscribeWidgets = runtime.subscribe((id, state) => {
        void stream.writeSSE({ event: "widget", data: JSON.stringify({ id, state }) });
      });
      let open = true;
      stream.onAbort(() => {
        open = false;
        unsubscribeConfig();
        unsubscribeWidgets();
      });
      // Sent once listening, so nothing that changes meanwhile is missed.
      await stream.writeSSE({ event: "config", data: JSON.stringify(store.state) });
      await stream.writeSSE({ event: "widgets", data: JSON.stringify(runtime.states) });
      // A ping every 25 s keeps proxies from closing an idle stream, and lets
      // the screen notice a stream that died without closing.
      while (open) {
        await stream.sleep(25_000);
        if (open) await stream.writeSSE({ event: "ping", data: "" });
      }
    }),
  );

  // Editing from the wall. Every change needs the cookie that /api/edit/unlock
  // sets once the browser gives the edit code from .env.
  const COOKIE = "marquee_edit";
  // Being on this machine counts only under its own name; under another, a
  // browser needs the cookie.
  const unlocked = (c: Context) => gate.allows(getCookie(c, COOKIE), byOwnName(c) ? clientAddress(c) : undefined);

  // The body as JSON, or null when it is not.
  const sent = (c: Context): Promise<unknown> => c.req.json().catch(() => null);

  // A route that changes something: an unlocked browser, a body the schema
  // takes, and then the change itself, which says what went wrong.
  const change = <S extends z.ZodType>(path: string, schema: S, make: (body: z.output<S>) => Promise<{ ok: true } | { ok: false; error: string }>) =>
    app.post(path, async (c) => {
      if (!unlocked(c)) return c.json({ error: "Enter the edit code first" }, 401);
      const body = schema.safeParse(await sent(c));
      if (!body.success) return c.json({ error: body.error.issues[0]?.message ?? "Bad request" }, 400);
      const result = await make(body.data);
      return result.ok ? c.json({ ok: true }) : c.json({ error: result.error }, 409);
    });

  app.get("/api/edit", (c) => c.json({ enabled: gate.enabled, unlocked: unlocked(c) }));

  app.post("/api/edit/unlock", async (c) => {
    const body = z.object({ code: z.string().max(200), remember: z.boolean().default(false) }).safeParse(await sent(c));
    if (!body.success) return c.json({ error: "Send the code as JSON" }, 400);
    const result = gate.unlock(body.data.code, clientAddress(c));
    if (!result.ok) {
      if (result.reason === "off") {
        const error = gate.trustsLocal ? "Editing from another device needs MARQUEE_EDIT_CODE in .env" : "Editing is off: set MARQUEE_EDIT_CODE in .env";
        return c.json({ error }, 403);
      }
      if (result.reason === "locked") return c.json({ error: `Too many wrong codes. Try again in ${result.retryAfter} s` }, 429);
      return c.json({ error: "That code is wrong" }, 401);
    }
    setCookie(c, COOKIE, result.token, {
      httpOnly: true,
      sameSite: "Strict",
      path: "/",
      ...(body.data.remember ? { maxAge: 400 * 24 * 3600 } : {}),
    });
    return c.json({ unlocked: true });
  });

  app.post("/api/bookmarks/preview", async (c) => {
    if (!unlocked(c)) return c.json({ error: "Enter the edit code first" }, 401);
    const body = z.object({ url: z.url({ protocol: /^https?$/ }) }).safeParse(await sent(c));
    if (!body.success) return c.json({ error: "That is not a web address" }, 400);
    return c.json(await fetchPreview(body.data.url));
  });

  change("/api/bookmarks", bookmarkEdit, (edit) => store.edit((text) => applyBookmarkEdit(text, edit)));

  change("/api/stocks", stockEdit, async (edit) => {
    // A typo would show as an error row on the wall, so ask Yahoo before saving.
    if (edit.op.op === "add") {
      const symbol = edit.op.symbol;
      try {
        await yahooQuote(symbol, undefined, AbortSignal.timeout(8000));
      } catch (error) {
        return { ok: false, error: `${symbol}: ${error instanceof Error ? error.message : "no quote"}` };
      }
    }
    return store.edit((text) => applyStockEdit(text, edit));
  });

  change("/api/sports", teamEdit, async (edit) => {
    // A typo would track a team that never plays, so ask ESPN before saving.
    if (edit.op.op === "add") {
      try {
        const found = await lookupTeam(edit.op.symbol, AbortSignal.timeout(8000));
        edit.op.symbol.team = found.abbr;
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : "ESPN does not know that team" };
      }
    }
    return store.edit((text) => applyTeamEdit(text, edit));
  });

  // The widget menu: each widget's settings form, and its changes.
  app.get("/api/widgets/fields", async (c) => {
    if (!unlocked(c)) return c.json({ error: "Enter the edit code first" }, 401);
    return c.json(pageFields(await readFile(store.path, "utf8")));
  });

  change("/api/widgets", widgetEdit, (edit) => store.edit((text) => applyWidgetEdit(text, edit, held)));

  // A press on a tile that does something upstream, such as merging a pull
  // request. The provider decides what a name may do.
  change("/api/widgets/act", z.object({ id: z.string().max(100), name: z.string().max(500) }), ({ id, name }) => runtime.act(id, name));

  // The widget types there are to add, with what to fill in for each.
  app.get("/api/widgets/addable", (c) => (unlocked(c) ? c.json(addable()) : c.json({ error: "Enter the edit code first" }, 401)));

  // Setting up: the keys Marquee has and lacks, and what it did not understand
  // in the files. A key itself never comes back out, and only a browser on
  // this machine that asks for it as this machine may send one, so it never
  // crosses the network in the clear.
  const atHome = (c: Context) => isLoopback(clientAddress(c)) && byOwnName(c);

  if (setup) {
    app.use("/api/setup/*", async (c, next) => {
      if (!unlocked(c)) return c.json({ error: "Enter the edit code first" }, 401);
      await next();
      c.header("cache-control", "no-store");
    });

    app.get("/api/setup", async (c) => c.json(await setup.info(atHome(c))));

    change("/api/setup", setupOp, (op) => setup.apply(op));

    app.post("/api/setup/key", async (c) => {
      if (!atHome(c)) return c.json({ error: "Keys can only be added on the PC that runs Marquee" }, 403);
      const body = keyOp.safeParse(await sent(c));
      if (!body.success) return c.json({ error: body.error.issues[0]?.message ?? "Bad request" }, 400);
      const result = await setup.save(body.data);
      return result.ok ? c.json(result) : c.json(result, 409);
    });
  }

  change("/api/wallpapers", wallpaperEdit, (edit) => store.edit((text) => applyWallpaperEdit(text, edit)));

  // The daily page. The screen says which day it is, since the server may sit
  // in another time zone.
  const day = z.string().refine(isDay);
  app.get("/api/daily", async (c) => {
    const asked = day.safeParse(c.req.query("day"));
    if (!asked.success) return c.json({ error: "Give a day as YYYY-MM-DD" }, 400);
    return c.json(await daily.info(asked.data));
  });

  // What happened between two times, asked of the widgets that keep track.
  const night = z.object({ since: z.coerce.number().int().positive(), until: z.coerce.number().int().positive() });
  app.get("/api/daily/overnight", async (c) => {
    const asked = night.safeParse({ since: c.req.query("since"), until: c.req.query("until") });
    const DAY = 24 * 60 * 60_000;
    if (!asked.success || asked.data.until - asked.data.since > DAY || Math.abs(Date.now() - asked.data.until) > 4 * DAY) return c.json({ error: "Give since and until, up to a day apart" }, 400);
    return c.json(await runtime.recap(asked.data.since, asked.data.until));
  });

  app.post("/api/daily/seen", async (c) => {
    if (!unlocked(c)) return c.json({ error: "Enter the edit code first" }, 401);
    const body = z.object({ day }).safeParse(await sent(c));
    // A day further off than a time zone would hide the page until it came.
    if (!body.success || Date.parse(body.data.day) > Date.now() + 2 * 24 * 60 * 60_000) return c.json({ error: "Give a day as YYYY-MM-DD" }, 400);
    await daily.markSeen(body.data.day);
    return c.json({ ok: true });
  });

  change("/api/daily", dailySettings, (settings) => store.edit((text) => applyDailyEdit(text, settings)));

  app.post("/api/daily/book", bodyLimit({ maxSize: MAX_BOOK, onError: (c) => c.json({ error: "That book is too big" }, 413) }), async (c) => {
    if (!unlocked(c)) return c.json({ error: "Enter the edit code first" }, 401);
    const result = await daily.addBook(Buffer.from(await c.req.arrayBuffer()));
    return result.ok ? c.json(result.book) : c.json({ error: result.error }, 409);
  });

  // The journal. What someone writes in the morning is theirs alone, so these
  // answer only a browser on this machine that asks for it as this machine,
  // and only once it may edit. Every other screen writes by hand.
  app.use("/api/journal/*", async (c, next) => {
    if (!atHome(c)) return c.json({ error: "The journal opens only on the PC that runs Marquee" }, 403);
    if (!unlocked(c)) return c.json({ error: "Enter the edit code first" }, 401);
    await next();
    c.header("cache-control", "no-store");
  });

  app.get("/api/journal/page", async (c) => {
    const asked = day.safeParse(c.req.query("day"));
    if (!asked.success) return c.json({ error: "Give a day as YYYY-MM-DD" }, 400);
    try {
      return c.json(await journal.info(asked.data));
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "The journal cannot be read" }, 409);
    }
  });

  // What was written on a day, for the journal tile's reading window.
  app.get("/api/journal/entries", async (c) => {
    const asked = day.safeParse(c.req.query("day"));
    if (!asked.success) return c.json({ error: "Give a day as YYYY-MM-DD" }, 400);
    try {
      const found = await entries.read(c.req.query("widget") ?? "", asked.data, c.req.query("memory") === "1");
      return found ? c.json(found) : c.json({ error: "That journal is not on the wall" }, 404);
    } catch (error) {
      return c.json({ error: error instanceof DayOneError ? error.message : "The journal cannot be read" }, 409);
    }
  });

  // The Day One journals there are, for Settings.
  app.get("/api/journal/journals", async (c) => c.json(await journal.journals()));

  // Whether Claude Code can correct a page on this PC, for Settings.
  app.get("/api/journal/proofreader", async (c) => c.json({ problem: await journal.proofProblem() }));

  // Opens a terminal that signs Claude Code in. The command is Marquee's own,
  // and nothing the browser sends goes into it.
  app.post("/api/journal/signin", async (c) => {
    const result = await journal.signIn();
    return result.ok ? c.json({ ok: true }) : c.json({ error: result.error }, 409);
  });

  // Corrects a page. The screen shows what changed, then asks for it to be saved.
  app.post("/api/journal/proof", async (c) => {
    const body = dayOp.safeParse(await sent(c));
    if (!body.success) return c.json({ error: "Send a day as YYYY-MM-DD" }, 400);
    return c.json(await journal.proof(body.data.day));
  });

  app.post("/api/journal/keep", async (c) => {
    const body = draftOp.safeParse(await sent(c));
    if (!body.success) return c.json({ error: "Send a day and its text" }, 400);
    const result = await journal.keep(body.data.day, body.data.text, body.data.response);
    return result.ok ? c.json({ ok: true }) : c.json({ error: result.error }, 409);
  });

  for (const step of ["save", "reopen", "send", "retry"] as const) {
    app.post(`/api/journal/${step}`, async (c) => {
      const body = dayOp.safeParse(await sent(c));
      if (!body.success) return c.json({ error: "Send a day as YYYY-MM-DD" }, 400);
      const result = await journal[step](body.data.day);
      return result.ok ? c.json(await journal.info(body.data.day)) : c.json({ error: result.error }, 409);
    });
  }

  // A habit ticked, put off, or gone out to do.
  change("/api/habits", habitOp, (op) => habits.apply(op));

  // An error a page hit. No edit code: it changes nothing on the wall, and a
  // screen that may not edit breaks like any other. faults.ts caps what it adds.
  app.post("/api/faults", bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    const report = pageReport.safeParse(await c.req.json().catch(() => null));
    if (!report.success) return c.json({ error: "Not an error report" }, 400);
    const { kind, place, ...error } = report.data;
    void faults?.note({ kind, place, error, fromPage: true });
    return c.body(null, 204);
  });

  app.onError((error, c) => {
    if (error instanceof HTTPException) return error.getResponse();
    console.error(error);
    void faults?.note({ kind: "route", place: "engine", error });
    return c.json({ error: "Marquee hit a problem" }, 500);
  });

  // An API path nothing above matched is a 404, not the page.
  app.all("/api/*", (c) => c.json({ error: "Not found" }, 404));

  if (clientRoot) {
    // The page must be asked for again each load, or a browser keeps showing
    // the old client after an update: with no Cache-Control it guesses how
    // long to reuse it. Vite's hashed assets never change under a name.
    app.use("/*", async (c, next) => {
      await next();
      if (c.res.ok) c.header("Cache-Control", c.req.path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache");
    });
    app.use("/*", serveStatic({ root: clientRoot }));
    app.get("*", serveStatic({ root: clientRoot, path: "index.html" }));
  }

  return app;
}

// A short hash of the built index.html, which names every hashed asset, so it
// changes with any change to the client. Null in dev, where Vite reloads.
export function buildId(clientRoot: string | null): string | null {
  if (!clientRoot) return null;
  try {
    return createHash("sha256").update(readFileSync(join(clientRoot, "index.html"))).digest("hex").slice(0, 12);
  } catch {
    return null;
  }
}

// When the client was built, as an ISO time: index.html's last write. Null
// in dev.
export function builtAt(clientRoot: string | null): string | null {
  if (!clientRoot) return null;
  try {
    return statSync(join(clientRoot, "index.html")).mtime.toISOString();
  } catch {
    return null;
  }
}

// What this machine calls itself. A page from elsewhere can point its own name
// at this address, and then its requests look like the wall's.
const LOCAL_NAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);
const byOwnName = (c: Context) => LOCAL_NAMES.has(new URL(c.req.url).hostname);

// The address the request came from, for counting wrong edit codes per
// device. Forwarded headers are not trusted: anyone can set them, and a
// guesser would change them to dodge the lock. Behind a reverse proxy every
// device shares the proxy's address, so the lock is shared again there.
function clientAddress(c: Context): string {
  try {
    return getConnInfo(c).remote.address ?? "unknown";
  } catch {
    return "unknown";
  }
}
