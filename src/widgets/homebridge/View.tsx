import { useEffect, useState } from "react";
import { motion } from "motion/react";
import type { ViewProps } from "../views.ts";
import type { Accessory, AccessoryKind, HomebridgeData } from "./schema.ts";
import { arrive } from "../press.tsx";
import { useFit } from "../useFit.ts";

function accessories(data: HomebridgeData | undefined): Accessory[] {
  return data?.rooms.flatMap((room) => room.accessories) ?? [];
}

// "All quiet" in olive, or what needs someone in clay, beside the tile's name.
export function HomebridgeSummary({ state }: ViewProps<"homebridge">) {
  const loud = accessories(state?.data as HomebridgeData | undefined).filter(
    (a) => a.attention,
  );
  if (loud.length === 0)
    return <span className="lab-summary is-up">All quiet</span>;
  return (
    <span className="lab-summary is-down">
      {loud.length === 1
        ? `${loud[0]!.name} ${loud[0]!.state.toLowerCase()}`
        : `${loud.length} need a look`}
    </span>
  );
}

// Quiet, the tile is each room's accessories, a cell apiece: what it is and
// what it is doing, lit when on or open. Something open, unlocked or alarming
// climbs into a clay card at the top that says for how long. A small tile
// keeps to the warmest reading and the count of what needs a look.
export function Homebridge({ widget, state }: ViewProps<"homebridge">) {
  const data = state?.data as HomebridgeData | undefined;
  // A house has more accessories than a homelab has services, so the tile
  // may shrink further before it cuts the last room off.
  const fit = useFit<HTMLDivElement>(0.6);
  if (!data) return null;
  const all = accessories(data);
  const loud = all.filter((a) => a.attention);

  if (widget.size === "small") {
    const reading =
      all.find((a) => a.kind === "thermostat") ??
      all.find((a) => a.kind === "temperature");
    return (
      <div className="hb-small">
        {reading && <span className="hb-small-figure">{reading.state}</span>}
        <span className={`hb-small-sub ${loud.length ? "is-down" : ""}`}>
          {loud.length
            ? loud.map((a) => `${a.name} ${a.state.toLowerCase()}`).join(", ")
            : (reading?.name ?? "All quiet")}
        </span>
      </div>
    );
  }

  const rooms = data.rooms.map((room) => ({
    ...room,
    accessories: room.accessories.filter((a) => !a.attention),
  }));

  return (
    <div className={`hb hb-${widget.size}`} ref={fit}>
      {loud.length > 0 && (
        <div className="lab-alerts">
          {loud.map((a) => (
            <Alert key={a.id} accessory={a} />
          ))}
        </div>
      )}
      {all.length === 0 && (
        <p className="hb-empty">
          No locks, sensors, lights or thermostats in Homebridge yet.
        </p>
      )}
      <div className="hb-rooms">
        {rooms
          .filter((room) => room.accessories.length > 0)
          .map((room) => (
            <section className="hb-room" key={room.name || "all"}>
              {room.name && <h3 className="hb-room-name">{room.name}</h3>}
              <ul className="hb-cells">
                {room.accessories.map((a) => (
                  <Cell key={a.id} accessory={a} />
                ))}
              </ul>
            </section>
          ))}
      </div>
    </div>
  );
}

function Cell({ accessory: a }: { accessory: Accessory }) {
  const label = `${a.name}: ${a.state}${a.detail ? `, ${a.detail}` : ""}${a.battery ? ", battery low" : ""}`;
  return (
    <li
      className={`hb-cell${a.on ? " is-on" : ""}`}
      title={label}
      style={
        a.level !== undefined
          ? { ["--hb-level" as string]: `${a.level}%` }
          : undefined
      }
    >
      <Glyph kind={a.kind} />
      <span className="hb-cell-text">
        <span className="hb-cell-name">{a.name}</span>
        <span className="hb-cell-state">
          {a.state}
          {a.detail && <span className="hb-cell-detail"> {a.detail}</span>}
          {a.battery && <span className="hb-cell-battery"> Battery low</span>}
        </span>
      </span>
    </li>
  );
}

function Alert({ accessory: a }: { accessory: Accessory }) {
  const now = useNow(30_000);
  const minutes = Math.floor((now - Date.parse(a.since)) / 60_000);
  const age = !a.changed
    ? "Since Marquee started"
    : minutes < 1
      ? "Just now"
      : minutes < 60
        ? `For ${minutes} min`
        : `For ${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  return (
    <motion.div {...arrive} className="lab-alert">
      <span className="lab-alert-head">
        {a.name}{" "}
        {a.kind === "leak" || a.kind === "smoke" || a.kind === "co"
          ? `reports ${a.state.toLowerCase()}`
          : `is ${a.state.toLowerCase()}`}
      </span>
      <span className="lab-alert-body">{age}.</span>
    </motion.div>
  );
}

function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

// One line icon per kind, drawn on a 24-unit grid in the tile's ink.
const GLYPHS: Record<AccessoryKind, string> = {
  lock: "M7 11V8a5 5 0 0 1 10 0v3 M5.5 11h13v9.5h-13z M12 15v2.5",
  garage:
    "M3 10l9-6 9 6v10.5 M3 10v10.5 M6.5 20.5v-8h11v8 M6.5 15.5h11 M6.5 18h11",
  door: "M6 20.5V3.5h12v17 M4 20.5h16 M14.5 12.5h.01",
  window: "M5 3.5h14v17H5z M12 3.5v17 M5 12h14",
  blinds: "M4 3.5h16 M5 3.5v12h14v-12 M5 7.5h14 M5 11.5h14 M12 15.5v4",
  contact: "M5 6h6v12H5z M14 6h5v12h-5z M8 12h.01",
  leak: "M12 3.5c3 4 5.5 7 5.5 10a5.5 5.5 0 0 1-11 0c0-3 2.5-6 5.5-10z",
  smoke:
    "M12 3.5c2 3 4.5 5 4.5 9a4.5 4.5 0 0 1-9 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-5 .5-7.5z",
  co: "M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0 M10 10.2a2.2 2.2 0 1 0 0 3.6 M14.5 9.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 1 0 0-4.4",
  motion:
    "M13 4.5a1.5 1.5 0 1 0 0 .01 M9 21l2.5-6 2.5 2.5V21 M8 12l3-4 3 2 2.5 3 M11 8l-1.5 5",
  temperature: "M10 4.5a2 2 0 0 1 4 0v9.8a4 4 0 1 1-4 0z M12 9v7",
  humidity:
    "M12 3.5c3 4 5.5 7 5.5 10a5.5 5.5 0 0 1-11 0c0-3 2.5-6 5.5-10z M9.5 15.5l5-5 M10 11h.01 M14 15h.01",
  thermostat:
    "M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0 M12 12l3-3 M12 6.5v1 M6.5 12h1 M16.5 12h1",
  light:
    "M9 17.5h6 M10 20.5h4 M12 3.5a5.5 5.5 0 0 0-3 10.1V17h6v-3.4A5.5 5.5 0 0 0 12 3.5z",
  switch: "M8 3.5h8v17H8z M10.5 7.5h3v4h-3z",
  outlet: "M5 4.5h14v15H5z M10 9v2.5 M14 9v2.5 M12 15v1.5",
  fan: "M12 12m-1.5 0a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0 M12 10.5C11 6 13 3.5 15.5 4.5S15 9 13.5 11 M13.5 12.5c4.5-1 7 1 6 3.5s-4.5.5-6.5-1 M10.5 13c-1 4.5-3.5 6.5-6 5s0-4.5 1.5-6.5",
};

function Glyph({ kind }: { kind: AccessoryKind }) {
  return (
    <svg className="hb-glyph" viewBox="0 0 24 24" aria-hidden="true">
      <path d={GLYPHS[kind]} />
    </svg>
  );
}
