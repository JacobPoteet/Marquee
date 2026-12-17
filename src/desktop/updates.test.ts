import { EventEmitter } from "node:events";
import type { WriteStream } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

// A stand-in for electron-updater's autoUpdater and the bits of Electron the
// updater reads, so the update-now flow runs without an installed app.
const fake = vi.hoisted(() => ({ updater: null as unknown as EventEmitter & Record<string, unknown>, packaged: true }));

vi.mock("electron", () => ({
  app: {
    get isPackaged() {
      return fake.packaged;
    },
  },
  powerMonitor: { getSystemIdleTime: () => 0, on: () => {} },
}));

vi.mock("electron-updater", async () => {
  const { EventEmitter } = await import("node:events");
  fake.updater = Object.assign(new EventEmitter(), {
    checkForUpdates: vi.fn(() => Promise.resolve(null)),
    quitAndInstall: vi.fn(),
    setFeedURL: vi.fn(),
  }) as unknown as EventEmitter & Record<string, unknown>;
  return { default: { autoUpdater: fake.updater } };
});

const { Updates } = await import("./updates.ts");

const log = { write: () => true } as unknown as WriteStream;

function setup(packaged = true) {
  fake.packaged = packaged;
  const states: string[] = [];
  const beforeInstall = vi.fn();
  const updates = new Updates(log, (state) => states.push(state.kind), beforeInstall);
  vi.useFakeTimers();
  updates.start();
  vi.useRealTimers();
  const updater = fake.updater as unknown as EventEmitter & { checkForUpdates: ReturnType<typeof vi.fn>; quitAndInstall: ReturnType<typeof vi.fn> };
  return { updates, updater, states, beforeInstall };
}

beforeEach(() => {
  fake.updater?.removeAllListeners();
  vi.clearAllMocks();
});

describe("Updates.now", () => {
  it("checks, then installs and restarts as soon as the update is down", () => {
    const { updates, updater, states, beforeInstall } = setup();
    updates.now();
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
    updater.emit("checking-for-update");
    updater.emit("update-available", { version: "0.5.0" });
    updater.emit("download-progress", { percent: 40.4 });
    expect(updates.state).toEqual({ kind: "downloading", version: "0.5.0", percent: 40 });
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
    updater.emit("update-downloaded", { version: "0.5.0" });
    expect(beforeInstall).toHaveBeenCalledTimes(1);
    expect(updater.quitAndInstall).toHaveBeenCalledWith(true, true);
    expect(updates.state).toEqual({ kind: "installing", version: "0.5.0" });
    expect(states).toEqual(["checking", "downloading", "downloading", "ready", "installing"]);
  });

  it("installs a downloaded update at once", () => {
    const { updates, updater } = setup();
    updater.emit("update-downloaded", { version: "0.5.0" });
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
    updates.now();
    expect(updater.checkForUpdates).not.toHaveBeenCalled();
    expect(updater.quitAndInstall).toHaveBeenCalledTimes(1);
  });

  it("installs a background download when it lands, without checking again", () => {
    const { updates, updater } = setup();
    updater.emit("update-available", { version: "0.5.0" });
    updates.now();
    expect(updater.checkForUpdates).not.toHaveBeenCalled();
    updater.emit("update-downloaded", { version: "0.5.0" });
    expect(updater.quitAndInstall).toHaveBeenCalledTimes(1);
  });

  it("forgets the press once a check finds nothing or fails", () => {
    const { updates, updater } = setup();
    updates.now();
    updater.emit("update-not-available");
    expect(updates.state.kind).toBe("current");
    // A later scheduled check downloads, and waits for the PC to idle.
    updater.emit("update-available", { version: "0.5.0" });
    updater.emit("update-downloaded", { version: "0.5.0" });
    expect(updater.quitAndInstall).not.toHaveBeenCalled();

    updates.now();
    expect(updater.quitAndInstall).toHaveBeenCalledTimes(1);
  });

  it("does nothing in a run from a checkout", () => {
    const { updates, updater } = setup(false);
    updates.now();
    expect(updates.state.kind).toBe("off");
    expect(updater.checkForUpdates).not.toHaveBeenCalled();
  });

  it("asks once while a check is running", () => {
    const { updates, updater } = setup();
    updates.now();
    updater.emit("checking-for-update");
    updates.now();
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
  });
});
