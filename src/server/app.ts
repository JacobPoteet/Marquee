import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { serveStatic } from "@hono/node-server/serve-static";
import type { ConfigStore } from "./store.ts";

export type AppOptions = {
  store: ConfigStore;
  version: string;
  // Folder holding the built client. Null in dev, where Vite serves it.
  clientRoot: string | null;
};

export function createApp({ store, version, clientRoot }: AppOptions): Hono {
  const app = new Hono();

  app.get("/api/health", (c) => c.json({ ok: true, version }));

  app.get("/api/config", (c) => c.json(store.state));

  // One stream per open screen. The server pushes a `config` event on every
  // reload, and widget data will travel the same stream.
  app.get("/api/events", (c) =>
    streamSSE(c, async (stream) => {
      await stream.writeSSE({ event: "config", data: JSON.stringify(store.state) });
      const unsubscribe = store.subscribe((state) => {
        void stream.writeSSE({ event: "config", data: JSON.stringify(state) });
      });
      let open = true;
      stream.onAbort(() => {
        open = false;
        unsubscribe();
      });
      // A comment line every 25 s keeps proxies from closing an idle stream.
      while (open) {
        await stream.sleep(25_000);
        if (open) await stream.write(": ping\n\n");
      }
    }),
  );

  if (clientRoot) {
    app.use("/*", serveStatic({ root: clientRoot }));
    app.get("*", serveStatic({ root: clientRoot, path: "index.html" }));
  }

  return app;
}
