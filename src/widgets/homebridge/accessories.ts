import type { Accessory, AccessoryKind, HomebridgeData } from "./schema.ts";

// The parts of a Homebridge UI service (hap-client's ServiceType) the tile reads.
export type Service = {
  aid: number;
  type: string;
  serviceName: string;
  uniqueId?: string;
  values: Record<string, unknown>;
  instance?: { username?: string };
};

export type LayoutRoom = { name?: string; services?: Array<{ uniqueId?: string; customName?: string; hidden?: boolean }> };

type Options = { only?: string[]; hide: string[]; units: "F" | "C" };

// What Marquee last saw of each accessory, kept between checks.
export type Seen = Map<string, { key: string; since: string; changed: boolean }>;

// Service types a camera accessory carries. Cameras and their motion sensors
// and doorbells belong to a camera tile, not this one.
const CAMERA = new Set(["CameraRTPStreamManagement", "CameraOperatingMode", "CameraRecordingManagement", "Doorbell"]);

// Turns the UI's services and room layout into rooms of accessories.
// Services of a type the tile does not draw are left out.
export function arrange(services: Service[], layout: LayoutRoom[], options: Options, seen: Seen, now: Date): HomebridgeData {
  const cameras = new Set(services.filter((s) => CAMERA.has(s.type)).map(accessoryOf));
  const placed = new Map<string, { room: string; name?: string; hidden: boolean }>();
  for (const room of layout) {
    for (const entry of room.services ?? []) {
      if (entry.uniqueId) placed.set(entry.uniqueId, { room: room.name ?? "", name: entry.customName || undefined, hidden: entry.hidden === true });
    }
  }
  const only = options.only?.map((n) => n.toLowerCase());
  const hide = new Set(options.hide.map((n) => n.toLowerCase()));

  const rooms = new Map<string, Accessory[]>();
  for (const room of layout) if (room.name && !rooms.has(room.name)) rooms.set(room.name, []);
  const present = new Set<string>();

  for (const service of services) {
    if (cameras.has(accessoryOf(service))) continue;
    const id = service.uniqueId ?? `${accessoryOf(service)}:${service.type}:${service.serviceName}`;
    const place = placed.get(id);
    if (place?.hidden) continue;
    const name = place?.name ?? service.serviceName;
    if (only ? !only.includes(name.toLowerCase()) : hide.has(name.toLowerCase())) continue;
    const reading = read(service, name, options.units);
    if (!reading) continue;

    const key = `${reading.state}|${reading.on}`;
    const last = seen.get(id);
    const entry = !last ? { key, since: now.toISOString(), changed: false } : last.key === key ? last : { key, since: now.toISOString(), changed: true };
    seen.set(id, entry);
    present.add(id);

    const room = place?.room ?? "";
    if (!rooms.has(room)) rooms.set(room, []);
    rooms.get(room)!.push({ id, name, ...reading, since: entry.since, changed: entry.changed });
  }
  for (const id of seen.keys()) if (!present.has(id)) seen.delete(id);

  // Rooms in the UI's order, then anything not placed in one.
  const ordered = [...rooms].filter(([name, list]) => list.length > 0 && name !== "");
  const loose = rooms.get("") ?? [];
  if (loose.length > 0) ordered.push([ordered.length > 0 ? "Other" : "", loose]);
  return { rooms: ordered.map(([name, accessories]) => ({ name, accessories })) };
}

const accessoryOf = (s: Service) => `${s.instance?.username ?? ""}:${s.aid}`;

type Reading = Omit<Accessory, "id" | "name" | "since" | "changed">;

// One service in words. Null for a type the tile does not draw.
export function read(service: Service, name: string, units: "F" | "C"): Reading | null {
  const v = service.values;
  const battery = v.StatusLowBattery === 1 ? { battery: true } : {};
  const temp = (c: unknown) => (typeof c === "number" ? `${Math.round(units === "F" ? (c * 9) / 5 + 32 : c)}°` : "–");
  const lit = (kind: AccessoryKind, on: boolean, state: string, attention = false): Reading => ({ kind, on, state, attention, ...battery });

  switch (service.type) {
    case "LockMechanism": {
      const state = v.LockCurrentState;
      if (state === 2) return lit("lock", true, "Jammed", true);
      if (state === 0) return lit("lock", true, "Unlocked", true);
      return lit("lock", false, state === 1 ? "Locked" : "Unknown");
    }
    case "GarageDoorOpener": {
      const words = ["Open", "Closed", "Opening", "Closing", "Stopped"];
      const state = typeof v.CurrentDoorState === "number" ? v.CurrentDoorState : 1;
      return lit("garage", state !== 1, words[state] ?? "Unknown", state !== 1);
    }
    case "Door":
    case "Window": {
      const open = typeof v.CurrentPosition === "number" && v.CurrentPosition > 0;
      return lit(service.type === "Door" ? "door" : "window", open, open ? "Open" : "Closed", open);
    }
    case "WindowCovering": {
      const position = typeof v.CurrentPosition === "number" ? v.CurrentPosition : 0;
      return lit("blinds", position > 0, position === 0 ? "Closed" : position === 100 ? "Open" : `${position}% open`);
    }
    case "ContactSensor": {
      const open = v.ContactSensorState === 1;
      const kind = /window/i.test(name) ? "window" : /door|gate/i.test(name) ? "door" : "contact";
      return lit(kind, open, open ? "Open" : "Closed", open);
    }
    case "LeakSensor":
      return v.LeakDetected === 1 ? lit("leak", true, "Leak", true) : lit("leak", false, "Dry");
    case "SmokeSensor":
      return v.SmokeDetected === 1 ? lit("smoke", true, "Smoke", true) : lit("smoke", false, "Clear");
    case "CarbonMonoxideSensor":
      return v.CarbonMonoxideDetected === 1 ? lit("co", true, "CO detected", true) : lit("co", false, "Clear");
    case "MotionSensor":
      return v.MotionDetected === true || v.MotionDetected === 1 ? lit("motion", true, "Motion") : lit("motion", false, "Still");
    case "OccupancySensor":
      return v.OccupancyDetected === 1 ? lit("motion", true, "Occupied") : lit("motion", false, "Empty");
    case "TemperatureSensor":
      return lit("temperature", false, temp(v.CurrentTemperature));
    case "HumiditySensor":
      return lit("humidity", false, typeof v.CurrentRelativeHumidity === "number" ? `${Math.round(v.CurrentRelativeHumidity)}%` : "–");
    case "Thermostat": {
      const mode = v.CurrentHeatingCoolingState;
      const detail = mode === 1 ? `Heating to ${temp(v.TargetTemperature)}` : mode === 2 ? `Cooling to ${temp(v.TargetTemperature)}` : "Idle";
      return { ...lit("thermostat", mode === 1 || mode === 2, temp(v.CurrentTemperature)), detail };
    }
    case "HeaterCooler": {
      const mode = v.Active === 0 ? 0 : v.CurrentHeaterCoolerState;
      const detail = mode === 2 ? "Heating" : mode === 3 ? "Cooling" : v.Active === 0 ? "Off" : "Idle";
      return { ...lit("thermostat", mode === 2 || mode === 3, temp(v.CurrentTemperature)), detail };
    }
    case "Lightbulb": {
      const on = v.On === true || v.On === 1;
      const level = typeof v.Brightness === "number" ? v.Brightness : undefined;
      return { ...lit("light", on, on ? (level !== undefined ? `${level}%` : "On") : "Off"), ...(on && level !== undefined ? { level } : {}) };
    }
    case "Switch":
    case "Outlet": {
      const on = v.On === true || v.On === 1;
      return lit(service.type === "Switch" ? "switch" : "outlet", on, on ? "On" : "Off");
    }
    case "Fan":
    case "Fanv2": {
      const on = v.Active === 1 || v.On === true || v.On === 1;
      return lit("fan", on, on ? "On" : "Off");
    }
    default:
      return null;
  }
}

// Kinds whose change makes the tile busy: something opened or unlocked.
const WATCHED = new Set<AccessoryKind>(["lock", "garage", "door", "window", "contact"]);
// Kinds that alert the moment they trip.
const ALARMS = new Set<AccessoryKind>(["leak", "smoke", "co"]);
// How long a change keeps the tile busy.
export const CHANGED_MS = 2 * 60_000;

export function level(data: HomebridgeData, alertMinutes: number, now: number): "quiet" | "active" | "alert" {
  const all = data.rooms.flatMap((room) => room.accessories);
  const age = (a: Accessory) => now - Date.parse(a.since);
  if (all.some((a) => a.attention && (ALARMS.has(a.kind) || a.state === "Jammed"))) return "alert";
  if (alertMinutes > 0 && all.some((a) => a.attention && WATCHED.has(a.kind) && age(a) >= alertMinutes * 60_000)) return "alert";
  if (all.some((a) => a.changed && WATCHED.has(a.kind) && age(a) < CHANGED_MS)) return "active";
  return "quiet";
}
