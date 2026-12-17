import { app, BrowserWindow, ipcMain, Menu, Notification, powerSaveBlocker, screen, session, shell, Tray, type Display as ElectronDisplay } from "electron";
import { createWriteStream, existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { linkTarget, pickDisplay } from "./display.ts";
import { Engine } from "./engine.ts";
import { loadSettings, saveSettings, type Settings } from "./settings.ts";
import { Updates, type UpdateState } from "./updates.ts";

// The Windows app: the Marquee engine in a utility process, the wall in a
// full-screen window on the monitor you pick, and a tray icon for the rest.
// `npm run desktop` runs it from a checkout; `npm run dist` builds the
// installer. Bundled to dist/desktop/main.mjs, so app.getAppPath() is the
// install's root either way.

const APP_ID = "io.github.jacobpoteet.marquee";
const BACKGROUND = "#141413";

// Your files: %APPDATA%\Marquee, or MARQUEE_HOME. Electron's own caches go in
// its app\ subfolder so config\ and .env stand out when you open the folder.
const home = process.env.MARQUEE_HOME ? resolve(process.env.MARQUEE_HOME) : join(app.getPath("appData"), "Marquee");
app.setPath("userData", join(home, "app"));
// Windows groups taskbar buttons by this ID and keeps one icon per ID. A run
// from a checkout is electron.exe, with Electron's icon, so it takes an ID of
// its own: sharing the installed app's would leave that icon on the real one.
app.setAppUserModelId(app.isPackaged ? APP_ID : `${APP_ID}.dev`);

// Not a top-level await: Electron fires `ready` only after the main module
// has finished loading, so awaiting it here would wait forever.
if (!app.requestSingleInstanceLock()) app.exit(0);
else void app.whenReady().then(run);

function run(): void {
  const root = app.getAppPath();
  const logs = join(home, "app", "logs");
  mkdirSync(logs, { recursive: true });
  const engineLog = createWriteStream(join(logs, "engine.log"), { flags: "w" });
  const updateLog = createWriteStream(join(logs, "updates.log"), { flags: "a" });
  const settingsFile = join(home, "app", "settings.json");
  const settings = loadSettings(settingsFile);
  const save = (change: Partial<Settings>) => {
    Object.assign(settings, change);
    saveSettings(settingsFile, settings);
  };

  Menu.setApplicationMenu(null);
  let window: BrowserWindow | null = null;
  let wall: string | null = null;
  let engineDown = false;
  let awake: number | null = null;

  // Once after an update, so you know the new version is the one running.
  const version = app.getVersion();
  const updated = settings.lastVersion !== version;
  if (settings.lastVersion && updated && Notification.isSupported()) {
    new Notification({ title: "Marquee updated", body: `Now running ${version}`, icon: join(root, "desktop", "icon.png") }).show();
  }
  save({ lastVersion: version });
  // A new version empties the window's cache before the wall loads, so the
  // page can never be the old version's: 0.3.0 and before served it with no
  // Cache-Control, and Chromium kept reusing it after an update.
  const fresh = updated ? session.defaultSession.clearCache().catch(() => {}) : Promise.resolve();

  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: settings.startAtLogin });
  setKeepAwake(settings.keepAwake);

  const engine = new Engine({
    script: join(root, "dist", "server", "main.mjs"),
    home,
    log: engineLog,
    onListening: (port) => {
      engineDown = false;
      const url = `http://127.0.0.1:${port}/`;
      // A restarted engine on the same port: the page reconnects by itself.
      if (url !== wall) {
        wall = url;
        void fresh.then(() => {
          if (window) void window.loadURL(url);
          else window = openWall(url);
          refreshTray();
        });
      }
      refreshTray();
    },
    onExit: () => {
      engineDown = true;
      refreshTray();
    },
  });

  const updates = new Updates(
    updateLog,
    (state) => {
      refreshTray();
      window?.webContents.send("updates:state", state);
    },
    () => engine.stop(),
  );

  // The widget menu's refresh button, through the preload. Only the wall's
  // own page may ask: a link it opened never loads in this window, but the
  // check costs nothing.
  const fromWall = (event: Electron.IpcMainInvokeEvent) => wall !== null && event.senderFrame?.url.startsWith(wall) === true;
  ipcMain.handle("updates:state", (event) => (fromWall(event) ? updates.state : null));
  ipcMain.handle("updates:now", (event) => {
    if (fromWall(event)) updates.now();
  });

  const tray = new Tray(join(root, "desktop", "tray.png"));
  tray.setToolTip("Marquee");
  tray.on("click", () => window?.show());
  refreshTray();

  engine.start();
  updates.start();

  app.on("second-instance", () => window?.show());
  app.on("before-quit", () => engine.stop());
  app.on("window-all-closed", () => app.quit());

  // Monitors come and go: the wall follows the one you chose, and falls back
  // to another until it returns.
  for (const event of ["display-added", "display-removed", "display-metrics-changed"] as const) {
    screen.on(event as "display-added", () => {
      if (window) place(window);
      refreshTray();
    });
  }

  function openWall(url: string): BrowserWindow {
    const target = chosenDisplay();
    const win = new BrowserWindow({
      ...target.workArea,
      show: false,
      title: "Marquee",
      backgroundColor: BACKGROUND,
      icon: join(root, "desktop", "icon.png"),
      autoHideMenuBar: true,
      // The preload gives the page the updater, and nothing else.
      webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: false, preload: join(root, "dist", "desktop", "preload.cjs") },
    });
    // Show without stealing focus from whatever you are doing on the main screen.
    win.once("ready-to-show", () => {
      place(win);
      win.showInactive();
    });

    // Bookmarks, homelab chips and headlines open in your default browser,
    // whether the tile opens them in place or in a new tab. The window never
    // leaves the wall, and never opens a second window.
    const follow = (target: string) => {
      if (wall && linkTarget(target, wall) === "browser") void shell.openExternal(target);
    };
    win.webContents.setWindowOpenHandler(({ url: target }) => {
      follow(target);
      return { action: "deny" };
    });
    win.webContents.on("will-navigate", (event, target) => {
      if (wall && linkTarget(target, wall) === "wall") return;
      event.preventDefault();
      follow(target);
    });

    // A crashed or hung page reloads instead of leaving a blank wall.
    win.webContents.on("render-process-gone", (_event, details) => {
      engineLog.write(`--- page gone: ${details.reason}\n`);
      setTimeout(() => win.webContents.reload(), 1000);
    });
    let hung: NodeJS.Timeout | null = null;
    win.on("unresponsive", () => {
      hung ??= setTimeout(() => win.webContents.forcefullyCrashRenderer(), 15_000);
    });
    win.on("responsive", () => {
      if (hung) clearTimeout(hung);
      hung = null;
    });

    win.webContents.on("before-input-event", (event, input) => {
      if (input.type !== "keyDown") return;
      if (input.key === "F11") {
        event.preventDefault();
        save({ fullscreen: !win.isFullScreen() });
        place(win);
      } else if (input.key === "F5") {
        event.preventDefault();
        win.webContents.reload();
      } else if (input.key === "F12") {
        event.preventDefault();
        win.webContents.toggleDevTools();
      }
    });

    win.on("closed", () => {
      window = null;
    });
    void win.loadURL(url);
    return win;
  }

  function chosenDisplay(): ElectronDisplay {
    const primary = screen.getPrimaryDisplay();
    const displays = screen.getAllDisplays().map((display) => ({ ...display, primary: display.id === primary.id }));
    return pickDisplay(displays, settings.display) ?? primary;
  }

  // Leave full screen, move to the monitor, then fill it again: Windows only
  // takes a full-screen window to the monitor it already sits on.
  function place(win: BrowserWindow): void {
    const target = chosenDisplay();
    if (win.isFullScreen()) win.setFullScreen(false);
    win.setBounds(target.workArea);
    if (settings.fullscreen) win.setFullScreen(true);
  }

  function setKeepAwake(on: boolean): void {
    if (on && awake === null) awake = powerSaveBlocker.start("prevent-display-sleep");
    if (!on && awake !== null) {
      powerSaveBlocker.stop(awake);
      awake = null;
    }
  }

  function refreshTray(): void {
    const primary = screen.getPrimaryDisplay();
    const current = chosenDisplay();
    const monitors = screen.getAllDisplays().map((display, index) => ({
      label: `${display.label || `Monitor ${index + 1}`}${display.id === primary.id ? " (main)" : ""}`,
      type: "radio" as const,
      checked: display.id === current.id,
      click: () => {
        save({ display: { id: display.id, label: display.label } });
        if (window) place(window);
        refreshTray();
      },
    }));
    const configFile = join(home, "config", "dashboard.yaml");

    tray.setToolTip(engineDown ? "Marquee: restarting the engine" : `Marquee ${version}`);
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: `Marquee ${version}`, enabled: false },
        { label: engineDown ? "Engine stopped, restarting" : updateLabel(updates.state), enabled: false },
        { type: "separator" },
        { label: "Show on", submenu: monitors },
        {
          label: "Full screen",
          type: "checkbox",
          checked: settings.fullscreen,
          click: (item) => {
            save({ fullscreen: item.checked });
            if (window) place(window);
          },
        },
        {
          label: "Keep the screen on",
          type: "checkbox",
          checked: settings.keepAwake,
          click: (item) => {
            save({ keepAwake: item.checked });
            setKeepAwake(item.checked);
          },
        },
        {
          label: "Start with Windows",
          type: "checkbox",
          checked: settings.startAtLogin,
          enabled: app.isPackaged,
          click: (item) => {
            save({ startAtLogin: item.checked });
            app.setLoginItemSettings({ openAtLogin: item.checked });
          },
        },
        { type: "separator" },
        { label: "Reload the wall", enabled: window !== null, click: () => window?.webContents.reload() },
        { label: "Open in browser", enabled: wall !== null, click: () => wall && void shell.openExternal(wall) },
        { label: "Edit dashboard.yaml", enabled: existsSync(configFile), click: () => void openFile(configFile) },
        { label: "Open config folder", click: () => void shell.openPath(home) },
        { label: "Open engine log", click: () => void shell.openPath(join(logs, "engine.log")) },
        { type: "separator" },
        updates.state.kind === "ready"
          ? { label: `Restart to update to ${updates.state.version}`, click: () => updates.now() }
          : { label: "Update now", enabled: app.isPackaged && updates.state.kind !== "installing", click: () => updates.now() },
        { label: "Quit Marquee", click: () => app.quit() },
      ]),
    );
  }
}

// The default app for .yaml, or Explorer with the file selected when there is none.
async function openFile(file: string): Promise<void> {
  const error = await shell.openPath(file);
  if (error) shell.showItemInFolder(file);
}

function updateLabel(state: UpdateState): string {
  switch (state.kind) {
    case "off":
      return state.reason;
    case "idle":
      return "Updates: waiting to check";
    case "checking":
      return "Checking for updates";
    case "current":
      return `Up to date (checked ${new Date(state.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })})`;
    case "downloading":
      return `Downloading ${state.version}: ${state.percent}%`;
    case "ready":
      return `${state.version} installs when the PC is idle`;
    case "installing":
      return `Restarting into ${state.version}`;
    case "error":
      return `Update failed: ${state.message.split("\n")[0]?.slice(0, 60)}`;
  }
}
