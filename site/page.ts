import "@fontsource/instrument-serif/400.css";
import "@fontsource/instrument-serif/400-italic.css";
import "@fontsource-variable/instrument-sans/wght.css";
import type { Demo } from "./demo/bridge.ts";
import type { EventName } from "./demo/data.ts";
import "./page.css";

// The wall in the frame behind the page is the real Marquee. Scrolling moves it
// through a day, one section at a time, and a click on the page pokes the tile
// under it.

const frame = document.querySelector<HTMLIFrameElement>("#wall")!;
const cursor = document.querySelector<HTMLElement>("#cursor")!;
const sections = [...document.querySelectorAll<HTMLElement>("[data-time]")];
const hero = sections[0]!;
const lede = document.querySelector<HTMLElement>(".lede")!;
const end = document.querySelector<HTMLElement>("#get")!;
const still = matchMedia("(prefers-reduced-motion: reduce)");
const BAND = 0.18;

let demo: Demo | undefined;
let shown: HTMLElement | null = null;

// ---- Scrolling ----

function follow(): void {
  const height = window.innerHeight;
  // The section across the middle of the screen has the wall.
  const now = sections.findLast((section) => section.getBoundingClientRect().top <= height * 0.5) ?? hero;
  if (now !== shown) {
    shown = now;
    for (const section of sections) section.classList.toggle("is-on", section === now);
    demo?.scene({
      time: now.dataset.time!,
      dark: now.dataset.dark !== undefined,
      events: (now.dataset.events?.split(" ") ?? []) as EventName[],
    });
    if (!now.dataset.events) pan("clock");
    if (now === hero) demo?.play(!still.matches);
  }
  // The wall starts under the hero's words, rides up with them to its place,
  // and leaves ahead of the last section.
  const under = lede.getBoundingClientRect().bottom + height * 0.035 - height * BAND;
  const leaving = Math.min(0, end.getBoundingClientRect().top - height);
  frame.contentDocument?.documentElement?.style.setProperty("--lift", `${Math.max(0, under) + leaving}px`);
}

let queued = false;
function queue(): void {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    follow();
    if (pointer) label(pointer);
  });
}
window.addEventListener("scroll", queue, { passive: true });
window.addEventListener("resize", queue);

// ---- Panning, where the screen is narrower than the wall ----

let offset = 0;
let drag: { x: number; from: number } | null = null;
function panTo(x: number): void {
  offset = Math.min(0, Math.max(window.innerWidth - frame.offsetWidth, x));
  frame.style.setProperty("--pan", `${offset}px`);
}
// Centres a widget's tile, and looks again until the wall has settled.
let looks: number[] = [];
function pan(type: string): void {
  looks.forEach(clearTimeout);
  looks = [150, 600, 1200].map((wait) =>
    window.setTimeout(() => {
      const tile = frame.contentDocument?.querySelector(`.tile-${type}`)?.getBoundingClientRect();
      if (tile && !drag) panTo(window.innerWidth / 2 - (tile.left + tile.width / 2));
    }, wait),
  );
}

// ---- Poking ----

// Whether the wall is what the pointer sees. Asked by place, since the page
// scrolls under a pointer that holds still.
const onWall = ({ clientX, clientY }: PointerEvent | MouseEvent) => !document.elementFromPoint(clientX, clientY)?.closest("a, button, .get");

let pointer: PointerEvent | MouseEvent | null = null;
function label(event: PointerEvent | MouseEvent): void {
  pointer = event;
  const text = demo && onWall(event) ? demo.label(event.clientX - offset, event.clientY) : null;
  cursor.classList.toggle("is-on", text !== null);
  document.body.style.cursor = text === null ? "" : "pointer";
  if (text === null) return;
  cursor.textContent = text;
  // Beside the pointer, or on its other side near the right edge.
  const left = event.clientX + 18 + cursor.offsetWidth > window.innerWidth ? event.clientX - 14 - cursor.offsetWidth : event.clientX + 18;
  cursor.style.transform = `translate(${left}px, ${event.clientY + 16}px)`;
}

document.addEventListener("pointerdown", (event) => {
  if (event.pointerType !== "mouse") drag = { x: event.clientX, from: offset };
});
document.addEventListener("pointermove", (event) => {
  if (event.pointerType === "mouse") label(event);
  else if (drag && Math.abs(event.clientX - drag.x) > 6) {
    looks.forEach(clearTimeout);
    frame.classList.add("is-dragged");
    panTo(drag.from + event.clientX - drag.x);
  }
});
for (const done of ["pointerup", "pointercancel"]) {
  document.addEventListener(done, () => {
    drag = null;
    frame.classList.remove("is-dragged");
  });
}
document.documentElement.addEventListener("pointerleave", () => {
  pointer = null;
  cursor.classList.remove("is-on");
});
document.addEventListener("click", (event) => {
  if (!demo || !onWall(event)) return;
  demo.poke(event.clientX - offset, event.clientY);
  if ((event as PointerEvent).pointerType === "mouse") label(event);
});

// ---- The wall is up ----

function start(): void {
  if (demo || !frame.contentWindow?.marqueeDemo) return;
  demo = frame.contentWindow.marqueeDemo;
  demo.onDark((dark) => document.documentElement.toggleAttribute("data-dark", dark));
  demo.onEvent(pan);
  shown = null;
  follow();
}
window.addEventListener("marquee-demo", start);
frame.addEventListener("load", start);
void document.fonts.ready.then(follow);
follow();
start();
