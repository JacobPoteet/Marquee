import { app, powerMonitor } from "electron";
import updater from "electron-updater";
import type { WriteStream } from "node:fs";
import type { UpdateState } from "../shared/updates.ts";

export type { UpdateState } from "../shared/updates.ts";

// Updates from GitHub releases, with nothing to click. The app checks at
// start and every half hour, downloads in the background (only the changed
// blocks of the installer), and installs once the PC has been idle for two
// minutes or the screen locks. The silent installer restarts Marquee on the
// same monitor, and Windows says once that it updated. `now()`, from the
// settings sheet's refresh button or the tray, skips the wait: it checks, and
// installs as soon as an update is down.

const { autoUpdater } = updater;

const CHECK_EVERY_MS = 30 * 60_000;
const FIRST_CHECK_MS = 10_000;
const IDLE_SECONDS = 120;
const HOLD_MS = 2 * 60_000;

export class Updates {
  state: UpdateState = { kind: "idle" };
  #onChange: (state: UpdateState) => void;
  #beforeInstall: () => void;
  #installing = false;
  // Someone asked to update now: install once the download lands.
  #eager = false;
  // No install by itself before this time: someone is at the daily page.
  #held = 0;

  constructor(log: WriteStream, onChange: (state: UpdateState) => void, beforeInstall: () => void) {
    this.#onChange = onChange;
    this.#beforeInstall = beforeInstall;
    const write = (level: string) => (message: unknown) => log.write(`${new Date().toISOString()} ${level} ${String(message)}\n`);
    autoUpdater.logger = { info: write("info"), warn: write("warn"), error: write("error"), debug: () => {} };
    autoUpdater.autoDownload = true;
    autoUpdater.disableWebInstaller = true;
    autoUpdater.autoInstallOnAppQuit = true;

    autoUpdater.on("checking-for-update", () => this.#set({ kind: "checking" }));
    autoUpdater.on("update-not-available", () => {
      this.#eager = false;
      this.#set({ kind: "current", at: new Date().toISOString() });
    });
    autoUpdater.on("update-available", (info) => this.#set({ kind: "downloading", version: info.version, percent: 0 }));
    autoUpdater.on("download-progress", (progress) => {
      if (this.state.kind === "downloading") this.#set({ ...this.state, percent: Math.round(progress.percent) });
    });
    autoUpdater.on("update-downloaded", (info) => {
      this.#set({ kind: "ready", version: info.version });
      if (this.#eager) this.install();
    });
    autoUpdater.on("error", (error) => {
      this.#eager = false;
      this.#set({ kind: "error", message: error?.message ?? String(error) });
    });
  }

  start(): void {
    if (!app.isPackaged) {
      this.#set({ kind: "off", reason: "Updates run in the installed app" });
      return;
    }
    // A test feed in place of GitHub: a folder of `npm run dist` output served
    // over HTTP. Only for trying the update flow before a release.
    // It downloads but never installs by itself: use the tray item or the
    // settings sheet's refresh button.
    const feed = process.env.MARQUEE_UPDATE_URL;
    if (feed) {
      autoUpdater.setFeedURL({ provider: "generic", url: feed });
      autoUpdater.autoInstallOnAppQuit = false;
    }
    setTimeout(() => this.check(), FIRST_CHECK_MS);
    setInterval(() => this.check(), CHECK_EVERY_MS);
    if (feed) return;
    // Install while nobody is looking: idle for a while, or the screen locked.
    setInterval(() => {
      if (this.state.kind === "ready" && Date.now() >= this.#held && powerMonitor.getSystemIdleTime() >= IDLE_SECONDS) this.install();
    }, 30_000);
    powerMonitor.on("lock-screen", () => {
      if (this.state.kind === "ready" && Date.now() >= this.#held) this.install();
    });
  }

  // Writing a journal by hand looks like an idle PC. The page asks again
  // while it is in use, so a page that is gone holds nothing for long.
  hold(): void {
    this.#held = Date.now() + HOLD_MS;
  }

  check(): void {
    if (this.state.kind === "off" || this.state.kind === "checking" || this.state.kind === "ready" || this.state.kind === "downloading" || this.#installing) return;
    autoUpdater.checkForUpdates().catch(() => {});
  }

  // Update now: a downloaded update installs at once, one on its way installs
  // when it lands, and otherwise a check starts that installs what it finds.
  now(): void {
    if (this.state.kind === "off" || this.#installing) return;
    this.#eager = true;
    if (this.state.kind === "ready") return this.install();
    this.check();
  }

  install(): void {
    if (this.state.kind !== "ready" || this.#installing) return;
    this.#installing = true;
    this.#set({ kind: "installing", version: this.state.version });
    this.#beforeInstall();
    // Silent, and run Marquee again once installed.
    autoUpdater.quitAndInstall(true, true);
  }

  #set(state: UpdateState): void {
    this.state = state;
    this.#onChange(state);
  }
}
