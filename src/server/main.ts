import { existsSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { EditGate, MIN_CODE_LENGTH } from "./edit-gate.ts";
import { WidgetRuntime } from "./runtime.ts";
import { ConfigStore } from "./store.ts";
import { providers } from "../widgets/providers.ts";

// Entry point: `node src/server/main.ts`. Node strips the types itself.
// `--dev` skips serving dist/client, since Vite serves the client in dev.

const dev = process.argv.includes("--dev");

if (existsSync(".env")) process.loadEnvFile(".env");

// In dev, PORT is the page's port (Vite's) and the API takes the one
// tools/dev.ts found free, so the two never collide.
const port = Number((dev ? process.env.MARQUEE_API_PORT : process.env.PORT) ?? 3000);
const host = process.env.HOST ?? "0.0.0.0";

const configPath = resolve(process.env.MARQUEE_CONFIG ?? pickConfig());
const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };

const store = new ConfigStore(configPath, process.env);
const state = await store.reload();
store.watch();

console.log(`Marquee ${version} reading ${relative(process.cwd(), configPath)}`);
for (const error of state.errors) console.warn(`  config: ${error}`);

const clientRoot = dev ? null : "dist/client";
if (clientRoot && !existsSync(clientRoot)) {
  console.warn("dist/client is missing. Run `npm run build` first, or `npm run dev`.");
}

const gate = process.env.MARQUEE_EDIT_OPEN === "1" ? EditGate.open() : new EditGate(process.env.MARQUEE_EDIT_CODE);
if (gate.isOpen) console.warn("MARQUEE_EDIT_OPEN is set: anyone who can reach this server can edit the wall, with no code. Remove it from .env once the wall is built.");
else console.log(gate.enabled ? "Editing from the wall is on (MARQUEE_EDIT_CODE is set)" : "Editing from the wall is off; set MARQUEE_EDIT_CODE in .env to turn it on");
if (gate.weak) console.warn(`MARQUEE_EDIT_CODE is shorter than ${MIN_CODE_LENGTH} characters, so it is easy to guess. Use a longer one.`);

// Widgets with a provider fetch on their own timers, restarting when their config changes.
const runtime = new WidgetRuntime(providers);
runtime.apply(store.config);
store.subscribe((_, config) => runtime.apply(config));

const app = createApp({ store, gate, runtime, version, clientRoot });
serve({ fetch: app.fetch, port, hostname: host }, (info) => {
  const where = dev ? "API for the Vite dev server" : `http://localhost:${info.port}`;
  console.log(`Listening on ${host}:${info.port} (${where})`);
});

// Your own config/dashboard.yaml when it exists, otherwise the tracked example.
function pickConfig(): string {
  if (existsSync("config/dashboard.yaml")) return "config/dashboard.yaml";
  console.warn("No config/dashboard.yaml yet; showing config.example/dashboard.yaml.");
  return "config.example/dashboard.yaml";
}
