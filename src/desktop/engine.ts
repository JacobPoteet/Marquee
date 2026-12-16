import { utilityProcess, type UtilityProcess } from "electron";
import type { WriteStream } from "node:fs";

// Runs the Marquee server (dist/server/main.mjs) in an Electron utility
// process: Electron's own Node, so the app ships no second runtime, and a
// crash there restarts the engine without taking the window down.

export type EngineOptions = {
  script: string;
  home: string;
  log: WriteStream;
  onListening: (port: number) => void;
  onExit: (code: number) => void;
};

const FIRST_RETRY_MS = 1000;
const MAX_RETRY_MS = 30_000;
// An engine that ran this long counts as healthy, and the next crash retries fast.
const HEALTHY_MS = 60_000;

export class Engine {
  #options: EngineOptions;
  #child: UtilityProcess | null = null;
  #stopping = false;
  #retry = FIRST_RETRY_MS;
  #timer: NodeJS.Timeout | null = null;
  port: number | null = null;

  constructor(options: EngineOptions) {
    this.#options = options;
  }

  start(): void {
    const { script, home, log } = this.#options;
    const started = Date.now();
    log.write(`\n--- engine starting ${new Date().toISOString()}\n`);
    const child = utilityProcess.fork(script, [], {
      cwd: home,
      env: { ...process.env, MARQUEE_HOME: home, MARQUEE_DESKTOP: "1" },
      stdio: "pipe",
      serviceName: "Marquee engine",
    });
    this.#child = child;
    child.stdout?.on("data", (chunk: Buffer) => log.write(chunk));
    child.stderr?.on("data", (chunk: Buffer) => log.write(chunk));
    child.on("message", (message: { type?: string; port?: number }) => {
      if (message?.type === "listening" && typeof message.port === "number") {
        this.port = message.port;
        this.#options.onListening(message.port);
      }
    });
    child.on("exit", (code) => {
      this.#child = null;
      if (this.#stopping) return;
      log.write(`--- engine exited with code ${code}\n`);
      this.#options.onExit(code);
      if (Date.now() - started > HEALTHY_MS) this.#retry = FIRST_RETRY_MS;
      this.#timer = setTimeout(() => this.start(), this.#retry);
      this.#retry = Math.min(this.#retry * 2, MAX_RETRY_MS);
    });
  }

  get running(): boolean {
    return this.#child !== null;
  }

  stop(): void {
    this.#stopping = true;
    if (this.#timer) clearTimeout(this.#timer);
    this.#child?.kill();
  }
}
