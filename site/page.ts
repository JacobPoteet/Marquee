import "@fontsource/instrument-serif/400.css";
import "@fontsource/instrument-serif/400-italic.css";
import "@fontsource-variable/instrument-sans/wght.css";
import { parse } from "yaml";
import { fit, homeLayout, pack, type Item, type Layout } from "../src/client/layout.ts";
import { configSchema } from "../src/shared/schema.ts";
import { busySize, shapes, shrinkLast, span, type TileSize } from "../src/widgets/placement.ts";
import type { EventName } from "./demo/data.ts";
import type { FromDemo, ToDemo } from "./demo/bridge.ts";
import type { LogEntry } from "./demo/server.ts";
import demoYaml from "./demo/dashboard.yaml?raw";
import "./page.css";

// ---- The demo wall: a 1600 by 900 screen, scaled to fit its frame. ----

const frame = document.querySelector<HTMLIFrameElement>("#wall")!;
const screen = frame.parentElement!;
const send = (message: ToDemo) => frame.contentWindow?.postMessage(message, window.location.origin);

new ResizeObserver(([entry]) => {
  frame.style.transform = `scale(${entry!.contentRect.width / 1600})`;
}).observe(screen);

const switches = document.querySelectorAll<HTMLButtonElement>("[data-event]");
const autoplay = document.querySelector<HTMLButtonElement>("#autoplay")!;
const log = document.querySelector<HTMLOListElement>("#log")!;
const editor = document.querySelector<HTMLTextAreaElement>("#yaml")!;
let startedAt = Date.now();

for (const button of switches) {
  button.addEventListener("click", () => {
    const on = button.getAttribute("aria-pressed") !== "true";
    send({ marquee: "event", name: button.dataset.event as EventName, on });
  });
}
autoplay.addEventListener("click", () => send({ marquee: "autoplay", on: autoplay.getAttribute("aria-pressed") !== "true" }));

function showSwitches(state: Record<EventName, boolean>): void {
  for (const button of switches) button.setAttribute("aria-pressed", String(state[button.dataset.event as EventName]));
}

function addLine(entry: LogEntry): void {
  const item = document.createElement("li");
  item.className = `log-${entry.kind}`;
  const seconds = Math.max(0, Math.round((entry.at - startedAt) / 1000));
  const time = document.createElement("time");
  time.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  item.append(time, document.createTextNode(entry.text));
  log.prepend(item);
  while (log.children.length > 40) log.lastElementChild!.remove();
}

window.addEventListener("message", (event: MessageEvent<FromDemo>) => {
  if (event.origin !== window.location.origin || event.source !== frame.contentWindow) return;
  const message = event.data;
  if (message.marquee === "ready") {
    startedAt = Date.now();
    log.replaceChildren();
    message.log.forEach(addLine);
    showSwitches(message.switches);
    if (!editor.dataset.touched) editor.value = message.yaml;
    showTheme();
  } else if (message.marquee === "log") {
    addLine(message.entry);
  } else if (message.marquee === "switches") {
    showSwitches(message.switches);
    autoplay.setAttribute("aria-pressed", String(message.autoplay));
  }
});

// Editing the YAML here is a save of dashboard.yaml on a real wall.
let typing: number | undefined;
editor.value = demoYaml;
editor.addEventListener("input", () => {
  editor.dataset.touched = "true";
  clearTimeout(typing);
  typing = window.setTimeout(() => send({ marquee: "yaml", text: editor.value }), 500);
});
document.querySelector("#yaml-reset")!.addEventListener("click", () => {
  editor.value = demoYaml;
  delete editor.dataset.touched;
  send({ marquee: "yaml", text: demoYaml });
});
// The theme switch writes `theme:` into the YAML, as you would on a real wall.
const themes = document.querySelectorAll<HTMLButtonElement>("[data-theme]");
function showTheme(): void {
  const current = /^theme:\s*(\w+)/m.exec(editor.value)?.[1] ?? "light";
  for (const button of themes) button.setAttribute("aria-pressed", String(button.dataset.theme === current));
}
for (const button of themes) {
  button.addEventListener("click", () => {
    const line = `theme: ${button.dataset.theme}`;
    editor.value = /^theme:.*$/m.test(editor.value) ? editor.value.replace(/^theme:.*$/m, line) : `${line}\n${editor.value}`;
    editor.dataset.touched = "true";
    showTheme();
    send({ marquee: "yaml", text: editor.value });
  });
}
editor.addEventListener("input", showTheme);
document.querySelector("#yaml-reset")!.addEventListener("click", showTheme);

document.querySelector("#yaml-break")!.addEventListener("click", () => {
  editor.value = editor.value.replace(/size: large/, "size: huge");
  editor.dataset.touched = "true";
  send({ marquee: "yaml", text: editor.value });
});

// ---- The fitter beside packing from scratch, on the demo's own tiles. ----

const config = configSchema.parse(parse(demoYaml));
const widgets = config.pages[0]!.widgets;
const names: Record<string, string> = {
  clock: "Clock", homelab: "Homelab", stocks: "Markets", tautulli: "Plex", news: "News", qbittorrent: "Downloads",
  arr: "Library", homebridge: "Home", bookmarks: "Bookmarks", pihole: "Pi-hole", proxmox: "Proxmox", search: "Search", weather: "Weather",
};
// Widgets whose trouble is an alert rather than activity.
const alerts = new Set(["homelab", "proxmox", "homebridge"]);
// Standby widgets have no home on the wall, so the comparison leaves them out.
const tiles = widgets.flatMap((widget, i) =>
  widget.show !== "always"
    ? []
    : [
        {
          id: String(i),
          name: widget.title ?? names[widget.type] ?? widget.type,
          type: widget.type,
          size: widget.size as TileSize,
          busy: busySize(widget),
          shrink: widget.shrink,
        },
      ],
);

const busy = new Set<string>(tiles.filter((t) => t.type === "tautulli" || t.type === "qbittorrent").map((t) => t.id));
const items = (): Item[] =>
  tiles.map((t) => ({
    id: t.id,
    size: t.size,
    busy: t.busy,
    level: busy.has(t.id) ? (alerts.has(t.type) ? "alert" : "active") : "quiet",
    shrink: t.shrink,
    shrinkLast: shrinkLast.has(t.type),
    ...(shapes[t.type] && { shapes: shapes[t.type] }),
  }));

const home = homeLayout(items())!;
const chips = document.querySelector("#busy-chips")!;
// The widgets whose data can make them busy. Weather and Markets grow only
// for the director's spotlight, which this comparison leaves out.
const reports = new Set(["homelab", "tautulli", "qbittorrent", "news", "arr", "homebridge", "proxmox"]);
for (const tile of tiles.filter((t) => t.busy && reports.has(t.type))) {
  const chip = document.createElement("button");
  chip.type = "button";
  chip.className = "chip";
  chip.textContent = tile.name;
  chip.setAttribute("aria-pressed", String(busy.has(tile.id)));
  chip.addEventListener("click", () => {
    if (busy.has(tile.id)) busy.delete(tile.id);
    else busy.add(tile.id);
    chip.setAttribute("aria-pressed", String(busy.has(tile.id)));
    compare();
  });
  chips.append(chip);
}

function draw(target: HTMLElement, layout: Layout | null, stats: HTMLElement): void {
  target.replaceChildren();
  if (!layout) {
    stats.textContent = "These sizes don't pack in listed order. Tiles spill off the bottom.";
    target.classList.add("is-broken");
    return;
  }
  target.classList.remove("is-broken");
  let moved = 0;
  let cells = 0;
  for (const tile of tiles) {
    const place = layout[tile.id]!;
    const from = home[tile.id]!;
    const distance = Math.abs(place.col - from.col) + Math.abs(place.row - from.row);
    const grew = span[place.size].w * span[place.size].h > span[tile.size].w * span[tile.size].h;
    if (distance > 0) moved++;
    cells += distance;
    const cell = document.createElement("div");
    cell.className = `mini-tile${grew ? " is-grown" : ""}${distance > 0 ? " is-moved" : ""}`;
    cell.style.gridColumn = `${place.col + 1} / span ${span[place.size].w}`;
    cell.style.gridRow = `${place.row + 1} / span ${span[place.size].h}`;
    cell.style.viewTransitionName = `${target.id}-${tile.id}`;
    cell.innerHTML = `<span class="mini-name"></span>${distance > 0 ? `<span class="mini-moved">moved ${distance}</span>` : ""}`;
    cell.firstElementChild!.textContent = tile.name;
    target.append(cell);
  }
  stats.innerHTML = `<b>${moved}</b> of ${tiles.length} tiles moved, <b>${cells}</b> cells of travel`;
}

function compare(): void {
  const update = () => {
    const fitted = fit(items());
    // The same sizes the fitter chose, packed again in listed order, the way a
    // CSS grid with dense flow would place them.
    const repacked = fitted && pack(tiles.map((t) => ({ id: t.id, size: fitted[t.id]!.size })));
    draw(document.querySelector("#grid-pack")!, repacked, document.querySelector("#stats-pack")!);
    draw(document.querySelector("#grid-fit")!, fitted, document.querySelector("#stats-fit")!);
  };
  // A click mid-transition skips the one running, which rejects its promise.
  if (document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) document.startViewTransition(update).ready.catch(() => undefined);
  else update();
}
compare();
