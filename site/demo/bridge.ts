import type { EventName } from "./data.ts";
import { pokeOf } from "./poke.ts";
import { server } from "./server.ts";
import { lookAgain, setTime } from "./time.ts";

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
  found.run();
  return true;
}

export function startBridge(): void {
  window.marqueeDemo = {
    scene: ({ time, dark, events }) => {
      play(false);
      setTime(time);
      server.setDark(dark);
      server.only(events);
      lookAgain();
    },
    play,
    label: (x, y) => hover(document.elementFromPoint(x, y)),
    poke: (x, y) => poke(document.elementFromPoint(x, y)),
    onDark: (listener) => server.onDark(listener),
    onEvent: (listener) => server.onEvent(listener),
  };

  // The tiles' own links point at made-up addresses, so a click pokes instead.
  document.addEventListener("click", (event) => {
    if (poke(event.target as Element)) event.preventDefault();
  });
  document.addEventListener("pointermove", (event) => hover(event.target as Element));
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
