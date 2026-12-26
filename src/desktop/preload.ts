import { contextBridge, ipcRenderer } from "electron";
import type { DesktopBridge, UpdateState } from "../shared/updates.ts";
import type { DesktopState } from "../shared/desktop.ts";

// The wall window's preload: the page gets the updater, the app's own
// settings and what the daily page asks, and nothing else.
// Sandboxed, so it is bundled on its own as CommonJS (vite.preload.config.ts).

const bridge: DesktopBridge = {
  updates: {
    state: () => ipcRenderer.invoke("updates:state") as Promise<UpdateState>,
    now: () => ipcRenderer.invoke("updates:now") as Promise<void>,
    onChange: (listener) => {
      const forward = (_event: unknown, state: UpdateState) => listener(state);
      ipcRenderer.on("updates:state", forward);
      return () => void ipcRenderer.off("updates:state", forward);
    },
  },
  daily: {
    opened: () => ipcRenderer.invoke("daily:opened") as Promise<boolean>,
    hold: () => ipcRenderer.invoke("daily:hold") as Promise<void>,
  },
  settings: {
    state: () => ipcRenderer.invoke("settings:state") as Promise<DesktopState | null>,
    set: (change) => ipcRenderer.invoke("settings:set", change) as Promise<void>,
    show: (monitor) => ipcRenderer.invoke("settings:show", monitor) as Promise<void>,
    identify: () => ipcRenderer.invoke("settings:identify") as Promise<void>,
    open: (what) => ipcRenderer.invoke("settings:open", what) as Promise<void>,
    onChange: (listener) => {
      const forward = (_event: unknown, state: DesktopState) => listener(state);
      ipcRenderer.on("settings:state", forward);
      return () => void ipcRenderer.off("settings:state", forward);
    },
    onOpen: (listener) => {
      const forward = () => listener();
      ipcRenderer.on("settings:open", forward);
      return () => void ipcRenderer.off("settings:open", forward);
    },
  },
};

contextBridge.exposeInMainWorld("marquee", bridge);
