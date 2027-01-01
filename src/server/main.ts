import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join, relative, resolve } from "node:path";
import { serve } from "@hono/node-server";
import { builtAt, createApp } from "./app.ts";
import { Daily } from "./daily.ts";
import { EditGate, isLoopback, MIN_CODE_LENGTH } from "./edit-gate.ts";
import { EnvFile } from "./env-file.ts";
import { Faults } from "./faults.ts";
import { Habits } from "./habits.ts";
import { pickConfig, resolveHome, seedHome } from "./home.ts";
import { DayOne } from "./dayone.ts";
import { Entries } from "./entries.ts";
import { WidgetRuntime } from "./runtime.ts";
import { Journal } from "./journal.ts";
import { Setup } from "./setup.ts";
import { ConfigStore } from "./store.ts";
import { habitsProvider } from "../widgets/habits/provider.ts";
import { journalProvider } from "../widgets/journal/provider.ts";
import { providers } from "../widgets/providers.ts";
import { REPORTED, type DeskReport } from "../shared/desk-report.ts";

// Entry point: `node src/server/main.ts`. Node strips the types itself.
// `--dev` skips serving dist/client, since Vite serves the client in dev.
//
// The release build bundles this file into dist/server/main.mjs, which the
// desktop app runs as an Electron utility process. Both sit two folders below
// the install's root, so `root` is the same either way. home.ts says what
// root and home hold.

const dev = process.argv.includes("--dev");
// Set by the desktop app, which reads the port back through parentPort.
const desktop = process.env.MARQUEE_DESKTOP === "1";

const root = resolve(import.meta.dirname, "../..");
const home = resolveHome(process.env, process.cwd());

const made = desktop ? seedHome(home, root) : [];
for (const file of made) console.log(`Created ${file}`);
const envFile = new EnvFile(join(home, ".env"), process.env);

// In dev, PORT is the page's port (Vite's) and the API takes the one
// tools/dev.ts found free, so the two never collide.
const wanted = Number((dev ? process.env.MARQUEE_API_PORT : process.env.PORT) ?? 3000);
// The desktop app stays on this machine unless .env says otherwise.
const host = process.env.HOST ?? (desktop ? "127.0.0.1" : "0.0.0.0");
// A desktop app must start even when another program holds 3000.
const port = desktop ? await freePort(wanted, host) : wanted;

const config = pickConfig(home, root, process.env);
if (config.example) console.warn("No config/dashboard.yaml yet; showing config.example/dashboard.yaml.");
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string };

const clientRoot = dev ? null : join(root, "dist", "client");
const faults = new Faults({ path: config.example ? null : join(dirname(config.path), "faults.json"), version, built: builtAt(clientRoot), clientRoot });
// Node stops here anyway, and the desktop app starts the engine again. Kept
// and sent first, or the crash leaves no trace.
let stopping = false;
process.on("uncaughtException", (error) => {
  console.error(error);
  if (stopping) return;
  stopping = true;
  void faults.note({ kind: "engine", place: "engine", error }).finally(() => process.exit(REPORTED));
});
// One promise nobody waited for is no reason to take the wall down.
process.on("unhandledRejection", (reason) => {
  console.error(reason);
  if (reason instanceof Error) void faults.note({ kind: "promise", place: "engine", error: reason });
});

const store = new ConfigStore(config.path, process.env, { keep: !config.example });
const state = await store.reload();
store.watch();

console.log(`Marquee ${version} reading ${relative(process.cwd(), config.path) || config.path}`);
for (const error of state.errors) console.warn(`  config: ${error}`);
for (const problem of store.problems) console.warn(`  config: ${problem.note}`);

if (clientRoot && !existsSync(clientRoot)) {
  console.warn("dist/client is missing. Run `npm run build` first, or `npm run dev`.");
}

// The desktop app trusts its own window, unless .env sets MARQUEE_EDIT_LOCAL=0.
const local = (process.env.MARQUEE_EDIT_LOCAL ?? (desktop ? "1" : "0")) === "1";
const gate = process.env.MARQUEE_EDIT_OPEN === "1" ? EditGate.open() : new EditGate(process.env.MARQUEE_EDIT_CODE, Date.now, { local });
if (gate.isOpen) console.warn("MARQUEE_EDIT_OPEN is set: anyone who can reach this server can edit the wall, with no code. Remove it from .env once the wall is built.");
else if (gate.trustsLocal) console.log(`Editing from this machine needs no code; ${process.env.MARQUEE_EDIT_CODE?.trim() ? "other devices use MARQUEE_EDIT_CODE" : "other devices cannot edit"}`);
else console.log(gate.enabled ? "Editing from the wall is on (MARQUEE_EDIT_CODE is set)" : "Editing from the wall is off; set MARQUEE_EDIT_CODE in .env to turn it on");
if (gate.weak) console.warn(`MARQUEE_EDIT_CODE is shorter than ${MIN_CODE_LENGTH} characters, so it is easy to guess. Use a longer one.`);

// Widgets with a provider fetch on their own timers, restarting when their config changes.
const habits: Habits = new Habits(store, { own: !config.example, states: () => runtime.states });
// One of these for both ways, since its syncs take turns.
const dayone = new DayOne();
const entries = new Entries(store, { dayone });
const runtime = new WidgetRuntime({ ...providers, habits: habitsProvider(habits), journal: journalProvider(entries) }, Date.now, (kind, place, error) => void faults.note({ kind, place, error }));
runtime.apply(store.config);
store.subscribe((_, next) => runtime.apply(next));

const daily = new Daily(store, !config.example);
const journal = new Journal(store, daily, { own: !config.example, dayone, sent: () => entries.changed() });
journal.start().catch((error: unknown) => console.warn(`journal: ${error instanceof Error ? error.message : "cannot be read"}`));
const setup = new Setup(store, envFile, { own: !config.example, fresh: made.some((file) => file === config.path), onKey: () => gate.setCode(process.env.MARQUEE_EDIT_CODE) });
// A key or the edit code changed by hand in .env counts at once too.
envFile.watch(() => {
  gate.setCode(process.env.MARQUEE_EDIT_CODE);
  void store.reload();
});
const app = createApp({ store, gate, runtime, daily, habits, journal, entries, setup, faults, held: (name) => Boolean(process.env[name]), private: gate.trustsLocal && isLoopback(host), version, clientRoot });
serve({ fetch: app.fetch, port, hostname: host }, (info) => {
  const where = dev ? "API for the Vite dev server" : `http://localhost:${info.port}`;
  console.log(`Listening on ${host}:${info.port} (${where})`);
  void faults.catchUp();
  // What the desktop app saw of the window and of an engine that died outright.
  parentPort()?.on("message", ({ data }) => {
    const { kind, ...error } = data as DeskReport;
    void faults.note({ kind, place: "engine", error });
  });
  parentPort()?.postMessage({ type: "listening", port: info.port, home, version });
});

// Electron's utility process hands the child a port to its parent.
type ParentPort = { postMessage(message: unknown): void; on(event: "message", listener: (event: { data: unknown }) => void): void };
function parentPort(): ParentPort | undefined {
  return (process as unknown as { parentPort?: ParentPort }).parentPort;
}

// The first port from `start` that nothing listens on.
async function freePort(start: number, hostname: string): Promise<number> {
  for (let candidate = start; candidate < start + 100; candidate++) {
    const free = await new Promise<boolean>((answer) => {
      const probe = createServer()
        .once("error", () => answer(false))
        .once("listening", () => probe.close(() => answer(true)))
        .listen(candidate, hostname);
    });
    if (free) return candidate;
  }
  throw new Error(`No free port from ${start} to ${start + 99}`);
}
