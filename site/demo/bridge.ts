import { events, type EventName } from "./data.ts";
import { server, type LogEntry } from "./server.ts";

// The page around the demo talks to it through messages: it flips events,
// sends edited YAML, and hears back the director's log and the switches.
// Opened on its own, the demo plays a short script by itself.

export type ToDemo = { marquee: "event"; name: EventName; on: boolean } | { marquee: "yaml"; text: string } | { marquee: "autoplay"; on: boolean };
export type FromDemo =
  | { marquee: "ready"; yaml: string; log: LogEntry[]; switches: Record<EventName, boolean> }
  | { marquee: "log"; entry: LogEntry }
  | { marquee: "switches"; switches: Record<EventName, boolean>; autoplay: boolean };

const parent = window.parent !== window ? window.parent : null;
const post = (message: FromDemo) => parent?.postMessage(message, window.location.origin);
const switches = () => Object.fromEntries(Object.keys(events).map((name) => [name, server.switches[name as EventName] !== null])) as Record<EventName, boolean>;

// Seconds into the loop, and the event it flips. The quiet stretch at the end
// is long enough for the director's spotlight.
const SCRIPT: Array<[number, EventName, boolean]> = [
  [4, "watch", true],
  [14, "download", true],
  [26, "outage", true],
  [44, "outage", false],
  [50, "breaking", true],
  [64, "download", false],
  [70, "watch", false],
  [78, "breaking", false],
];
const LOOP_S = 170;

let timers: number[] = [];
let playing = false;

function autoplay(on: boolean): void {
  timers.forEach(clearTimeout);
  timers = [];
  playing = on;
  if (on) {
    const run = () => {
      timers = SCRIPT.map(([at, name, value]) => window.setTimeout(() => server.set(name, value), at * 1000));
      timers.push(window.setTimeout(run, LOOP_S * 1000));
    };
    run();
  }
  post({ marquee: "switches", switches: switches(), autoplay: playing });
}

export function startBridge(): void {
  server.onLog((entry) => {
    post({ marquee: "log", entry });
    post({ marquee: "switches", switches: switches(), autoplay: playing });
  });
  window.addEventListener("message", (event: MessageEvent<ToDemo>) => {
    if (event.origin !== window.location.origin || typeof event.data !== "object" || !event.data) return;
    const message = event.data;
    if (message.marquee === "event") {
      if (playing) autoplay(false);
      server.set(message.name, message.on);
    } else if (message.marquee === "yaml") {
      server.load(message.text);
    } else if (message.marquee === "autoplay") {
      autoplay(message.on);
    }
  });
  post({ marquee: "ready", yaml: server.text, log: server.log, switches: switches() });
  autoplay(new URLSearchParams(window.location.search).get("autoplay") !== "0");
}
