import type { EventName } from "./data.ts";
import { pokeOf } from "./poke.ts";
import { server, widgetOf } from "./server.ts";
import { startSky } from "./sky.ts";
import { hourNow, lookAgain, setTime } from "./time.ts";

// How the page around the demo drives it. Both come from the same origin, so
// the page calls these straight through the frame's window. Opened on its own,
// the demo plays its loop until you click a tile.
export type Scene = { time: string; dark: boolean; events: EventName[] };
export type Demo = {
  // Sets the wall to a moment: its time, its light, and only these events.
  scene: (scene: Scene) => void;
  play: (on: boolean) => void;
  // What a click at this point of the frame does, or null for nothing.
  label: (x: number, y: number) => string | null;
  poke: (x: number, y: number) => boolean;
  onDark: (listener: (dark: boolean) => void) => void;
  // Names the widget an event belongs to, each time one switches on.
  onEvent: (listener: (widget: string) => void) => void;
};
declare global {
  interface Window {
    marqueeDemo?: Demo;
  }
}

// Seconds into the loop, and the event it flips.
const SCRIPT: Array<[number, EventName, boolean]> = [
  [2.2, "rally", true],
  [7, "rally", false],
  [7.8, "watch", true],
  [11, "watch2", true],
  [15.5, "watch", false],
  [16.3, "outage", true],
  [22, "outage", false],
  [22.8, "pull", true],
  [27, "game", true],
  [32, "game", false],
  [32.5, "pull", false],
];
const LOOP_S = 34;

let timers: number[] = [];

// Brings one widget's tile forward and fades the rest back. The tile first
// takes its place on the wall, so you see where it came from.
const FOCUS_AFTER = [650, 1_000, 1_500];
let focusing: number[] = [];
function focus(type: string | null): void {
  focusing.forEach(clearTimeout);
  const root = document.documentElement;
  root.classList.remove("has-focus");
  for (const tile of document.querySelectorAll("[data-focus]")) tile.removeAttribute("data-focus");
  if (!type) return;
  focusing = FOCUS_AFTER.map((wait) =>
    window.setTimeout(() => {
      const tile = document.querySelector<HTMLElement>(`.tile-${type}`);
      if (!tile) return;
      if (!tile.hasAttribute("data-focus")) {
        // It grows from the point that keeps it inside the wall.
        const [box, wall] = [tile.getBoundingClientRect(), document.querySelector(".wall")!.getBoundingClientRect()];
        const share = (at: number, from: number, room: number) => (room > 1 ? Math.min(1, Math.max(0, (at - from) / room)) * 100 : 50);
        tile.style.transformOrigin = `${share(box.left, wall.left, wall.width - box.width)}% ${share(box.top, wall.top, wall.height - box.height)}%`;
        tile.setAttribute("data-focus", "");
      }
      root.classList.add("has-focus");
    }, wait),
  );
}

function play(on: boolean): void {
  timers.forEach(clearTimeout);
  timers = [];
  if (!on) return;
  timers = SCRIPT.map(([at, name, value]) => window.setTimeout(() => server.set(name, value), at * 1000));
  timers.push(window.setTimeout(() => play(true), LOOP_S * 1000));
}

// Marks the tile under the pointer, so it lifts.
let hovered: Element | null = null;
function hover(element: Element | null): string | null {
  const poke = pokeOf(element);
  const tile = poke ? element!.closest(".tile") : null;
  if (tile !== hovered) {
    hovered?.removeAttribute("data-hover");
    tile?.setAttribute("data-hover", "");
    hovered = tile;
  }
  return poke?.label ?? null;
}

function poke(element: Element | null): boolean {
  const found = pokeOf(element);
  if (!found) return false;
  play(false);
  focus(null);
  found.run();
  return true;
}

export function startBridge(): void {
  const sky = startSky();
  // Turning the lights off at breakfast brings the night with it.
  const paint = () => {
    const hour = hourNow();
    const light = hour > 6.8 && hour < 17.5;
    sky?.hour(server.dark === light ? (server.dark ? 22 : 10) : hour);
  };
  server.onDark(paint);
  paint();
  window.setInterval(paint, 60_000);
  window.marqueeDemo = {
    scene: ({ time, dark, events }) => {
      play(false);
      setTime(time);
      server.setDark(dark);
      server.only(events);
      lookAgain();
      paint();
      focus(events[0] ? widgetOf[events[0]] : null);
    },
    play,
    label: (x, y) => {
      sky?.look((x / window.innerWidth) * 2 - 1);
      return hover(document.elementFromPoint(x, y));
    },
    poke: (x, y) => poke(document.elementFromPoint(x, y)),
    onDark: (listener) => server.onDark(listener),
    onEvent: (listener) => server.onEvent(listener),
  };

  // The tiles' own links point at made-up addresses, so a click pokes instead.
  document.addEventListener("click", (event) => {
    if (poke(event.target as Element)) event.preventDefault();
  });
  document.addEventListener("pointermove", (event) => {
    sky?.look((event.clientX / window.innerWidth) * 2 - 1);
    hover(event.target as Element);
  });
  // Tab reaches each tile, and Enter pokes it.
  document.addEventListener("keydown", (event) => {
    const target = event.target as Element;
    if (event.key === "Enter" && target.matches(".tile") && poke(target)) event.preventDefault();
  });
  new MutationObserver(() => {
    for (const tile of document.querySelectorAll<HTMLElement>(".tile:not([tabindex])")) if (pokeOf(tile)) tile.tabIndex = 0;
  }).observe(document.body, { childList: true, subtree: true });

  if (window.parent === window) {
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) play(true);
  } else {
    document.documentElement.classList.add("embedded");
    window.parent.dispatchEvent(new Event("marquee-demo"));
  }
}
