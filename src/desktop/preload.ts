import { contextBridge, ipcRenderer } from "electron";
import type { DesktopBridge, UpdateState } from "../shared/updates.ts";

// The wall window's preload: the page gets the updater, and nothing else.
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
};

contextBridge.exposeInMainWorld("marquee", bridge);
