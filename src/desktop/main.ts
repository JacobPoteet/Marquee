import { app, BrowserWindow, ipcMain, Menu, Notification, powerSaveBlocker, screen, session, shell, Tray, type Display as ElectronDisplay } from "electron";
import { createWriteStream, existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { linkTarget, monitorsOf, pickDisplay } from "./display.ts";
import { Engine } from "./engine.ts";
import { cameBack, clean, holdsAwake, loadSettings, saveSettings, shown, type Settings } from "./settings.ts";
import type { DesktopState, Openable } from "../shared/desktop.ts";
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
  const configFile = join(home, "config", "dashboard.yaml");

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
  // Whether someone opened the app, for the daily page: the first page of the
  // run learns it once, and a page that loads later is a reload.
  let opened = !cameBack(settings, Date.now());
  delete settings.restarting;
  save({ lastVersion: version });
  // A new version empties the window's cache before the wall loads, so the
  // page can never be the old version's: 0.3.0 and before served it with no
  // Cache-Control, and Chromium kept reusing it after an update.
  const fresh = updated ? session.defaultSession.clearCache().catch(() => {}) : Promise.resolve();

  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: settings.startAtLogin });
  applyAwake();
  // Screen-on hours start and end on the minute.
  setInterval(applyAwake, 30_000);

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
    () => {
      save({ restarting: Date.now() });
      engine.stop();
    },
  );

  // The widget menu's refresh button, through the preload. Only the wall's
  // own page may ask: a link it opened never loads in this window, but the
  // check costs nothing.
  const fromWall = (event: Electron.IpcMainInvokeEvent) => wall !== null && event.senderFrame?.url.startsWith(wall) === true;
  ipcMain.handle("updates:state", (event) => (fromWall(event) ? updates.state : null));
  ipcMain.handle("updates:now", (event) => {
    if (fromWall(event)) updates.now();
  });

  // The daily page, through the same preload and the same check.
  ipcMain.handle("daily:opened", (event) => {
    if (!fromWall(event)) return false;
    const answer = opened;
    opened = false;
    return answer;
  });
  ipcMain.handle("daily:hold", (event) => {
    if (fromWall(event)) updates.hold();
  });

  // The settings sheet, through the same preload and the same check.
  ipcMain.handle("settings:state", (event) => (fromWall(event) ? desktopState() : null));
  ipcMain.handle("settings:set", (event, change: unknown) => {
    if (fromWall(event)) update(clean(change));
  });
  ipcMain.handle("settings:show", (event, id: unknown) => {
    if (fromWall(event) && typeof id === "number") showOn(id);
  });
  ipcMain.handle("settings:identify", (event) => {
    if (fromWall(event)) identify();
  });
  ipcMain.handle("settings:open", (event, what: unknown) => {
    if (fromWall(event)) open(what as Openable);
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
      pushState();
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
      // The preload gives the page the updater, the settings and what the daily
      // page asks, and nothing else.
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

    // The right words for a misspelled one, on a right click. Electron marks
    // them in a field but brings no menu of its own.
    win.webContents.on("context-menu", (_event, { misspelledWord, dictionarySuggestions }) => {
      if (!misspelledWord) return;
      Menu.buildFromTemplate([
        ...(dictionarySuggestions.length > 0 ? dictionarySuggestions.map((word) => ({ label: word, click: () => win.webContents.replaceMisspelling(word) })) : [{ label: "No suggestions", enabled: false }]),
        { type: "separator" },
        { label: "Add to dictionary", click: () => win.webContents.session.addWordToSpellCheckerDictionary(misspelledWord) },
      ]).popup({ window: win });
    });

    // A crashed or hung page reloads instead of leaving a blank wall.
    win.webContents.on("render-process-gone", (_event, details) => {
      engineLog.write(`--- page gone: ${details.reason}\n`);
      // "killed" is us below, or someone in Task Manager.
      if (details.reason !== "clean-exit" && details.reason !== "killed") engine.report({ kind: "window", name: "PageGone", message: `The page went away: ${details.reason}` });
      setTimeout(() => win.webContents.reload(), 1000);
    });
    let hung: NodeJS.Timeout | null = null;
    win.on("unresponsive", () => {
      hung ??= setTimeout(() => {
        engine.report({ kind: "window", name: "PageHung", message: "The page stopped answering for 15 seconds" });
        win.webContents.forcefullyCrashRenderer();
      }, 15_000);
    });
    win.on("responsive", () => {
      if (hung) clearTimeout(hung);
      hung = null;
    });

    win.webContents.on("before-input-event", (event, input) => {
      if (input.type !== "keyDown") return;
      if (input.key === "F11") {
        event.preventDefault();
        update({ fullscreen: !win.isFullScreen() });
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
  // takes a full-screen window to the monitor it already sits on. Leaving
  // full screen finishes later and puts back the window's old size and place,
  // so the move waits for it, or for a moment if the event never comes.
  function place(win: BrowserWindow): void {
    const move = () => {
      if (win.isDestroyed()) return;
      win.setBounds(chosenDisplay().workArea);
      if (settings.fullscreen) win.setFullScreen(true);
    };
    if (!win.isFullScreen()) return move();
    let done = false;
    const once = () => {
      if (done) return;
      done = true;
      move();
    };
    win.once("leave-full-screen", () => setTimeout(once, 50));
    setTimeout(once, 600);
    win.setFullScreen(false);
  }

  function applyAwake(): void {
    const on = holdsAwake(settings, new Date());
    if (on && awake === null) awake = powerSaveBlocker.start("prevent-display-sleep");
    if (!on && awake !== null) {
      powerSaveBlocker.stop(awake);
      awake = null;
    }
  }

  // One way in for every change, from the sheet, the tray or a key: save it,
  // act on it, and tell the tray and the page.
  function update(change: Partial<Settings>): void {
    save(change);
    if (change.fullscreen !== undefined && window) place(window);
    if (change.keepAwake !== undefined || change.awakeHours !== undefined) applyAwake();
    if (change.startAtLogin !== undefined && app.isPackaged) app.setLoginItemSettings({ openAtLogin: settings.startAtLogin });
    refreshTray();
    pushState();
  }

  function showOn(id: number): void {
    const display = screen.getAllDisplays().find((each) => each.id === id);
    if (!display) return;
    save({ display: { id: display.id, label: display.label } });
    if (window) place(window);
    refreshTray();
    pushState();
  }

  function monitors() {
    const primary = screen.getPrimaryDisplay();
    const displays = screen.getAllDisplays().map((display) => ({ ...display, primary: display.id === primary.id }));
    return monitorsOf(displays, chosenDisplay().id);
  }

  function desktopState(): DesktopState {
    return { settings: shown(settings), monitors: monitors(), version, packaged: app.isPackaged };
  }

  function pushState(): void {
    window?.webContents.send("settings:state", desktopState());
  }

  function open(what: Openable): void {
    if (what === "config") void shell.openPath(home);
    else if (what === "dashboard" && existsSync(configFile)) void openFile(configFile);
    else if (what === "log") void shell.openPath(join(logs, "engine.log"));
  }

  // Each monitor's number, big in its middle for a few seconds, the way
  // Windows' display settings do it: two monitors of one model share a name.
  let identifying: BrowserWindow[] = [];
  function identify(): void {
    for (const each of identifying) if (!each.isDestroyed()) each.close();
    const size = { width: 320, height: 240 };
    identifying = monitors().map((monitor) => {
      const badge = new BrowserWindow({
        ...size,
        x: Math.round(monitor.bounds.x + (monitor.bounds.width - size.width) / 2),
        y: Math.round(monitor.bounds.y + (monitor.bounds.height - size.height) / 2),
        frame: false,
        transparent: true,
        resizable: false,
        movable: false,
        focusable: false,
        skipTaskbar: true,
        show: false,
        webPreferences: { sandbox: true, contextIsolation: true, javascript: false },
      });
      // Above the wall even when it fills its monitor.
      badge.setAlwaysOnTop(true, "screen-saver");
      badge.setIgnoreMouseEvents(true);
      badge.once("ready-to-show", () => badge.showInactive());
      void badge.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(badgePage(monitor.number, monitor.label, monitor.current))}`);
      return badge;
    });
    const shownNow = identifying;
    setTimeout(() => {
      for (const each of shownNow) if (!each.isDestroyed()) each.close();
    }, 3500);
  }

  function refreshTray(): void {
    const choices = monitors().map((monitor) => ({
      label: `${monitor.number}. ${monitor.label}${monitor.primary ? " (main)" : ""}`,
      type: "radio" as const,
      checked: monitor.current,
      click: () => showOn(monitor.id),
    }));

    tray.setToolTip(engineDown ? "Marquee: restarting the engine" : `Marquee ${version}`);
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: `Marquee ${version}`, enabled: false },
        { label: engineDown ? "Engine stopped, restarting" : updateLabel(updates.state), enabled: false },
        { type: "separator" },
        {
          label: "Settings…",
          enabled: window !== null,
          click: () => {
            window?.show();
            window?.webContents.send("settings:open");
          },
        },
        { label: "Show on", submenu: [...choices, { type: "separator" }, { label: "Identify monitors", click: () => identify() }] },
        {
          label: "Full screen",
          type: "checkbox",
          checked: settings.fullscreen,
          click: (item) => update({ fullscreen: item.checked }),
        },
        {
          label: "Keep the screen on",
          type: "checkbox",
          checked: settings.keepAwake,
          click: (item) => update({ keepAwake: item.checked }),
        },
        {
          label: "Start with Windows",
          type: "checkbox",
          checked: settings.startAtLogin,
          enabled: app.isPackaged,
          click: (item) => update({ startAtLogin: item.checked }),
        },
        { type: "separator" },
        { label: "Reload the wall", enabled: window !== null, click: () => window?.webContents.reload() },
        { label: "Open in browser", enabled: wall !== null, click: () => wall && void shell.openExternal(wall) },
        { label: "Edit dashboard.yaml", enabled: existsSync(configFile), click: () => open("dashboard") },
        { label: "Open config folder", click: () => open("config") },
        { label: "Open engine log", click: () => open("log") },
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

// The page Identify shows on a monitor: its number and name, olive on the
// one the wall is on. Plain HTML with no script, loaded from a data: URL.
function badgePage(number: number, label: string, current: boolean): string {
  const name = label.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);
  return `<!doctype html><html><body style="margin:0;height:100vh;display:grid;place-items:center;background:transparent;font-family:Segoe UI,sans-serif">
<div style="width:300px;height:220px;border-radius:28px;display:grid;place-content:center;text-align:center;color:#faf9f5;background:${current ? "rgb(79 102 52 / 0.94)" : "rgb(20 20 19 / 0.88)"}">
<div style="font-size:120px;line-height:1;font-weight:300">${number}</div>
<div style="font-size:16px;margin-top:10px;opacity:0.85">${name}${current ? "<br>Marquee is here" : ""}</div></div></body></html>`;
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
