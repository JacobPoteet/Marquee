import { z } from "zod";
import { placement } from "../placement.ts";

// Homebridge accessories through the Homebridge UI (homebridge-config-ui-x).
// `url` is the UI's address, usually port 8581. Give a UI user's `username`
// and `password` (keep them in .env), or leave both out when the UI's login
// is switched off. The UI only shares accessories while Homebridge runs with
// accessory control on: Settings, Startup & Environment, Enable UI Accessory
// Control.
export const homebridgeSchema = z.object({
  type: z.literal("homebridge"),
  ...placement("tall"),
  url: z.url(),
  username: z.string().optional(),
  password: z.string().optional(),
  // Names of accessories to show, as Homebridge names them. Leave out to show
  // every lock, door, sensor, light and thermostat.
  only: z.array(z.string()).optional(),
  // Names of accessories to leave out.
  hide: z.array(z.string()).default([]),
  // Minutes a door or window may stand open, or a lock unlocked, before the
  // tile raises an alert. 0 never does. Leaks, smoke and carbon monoxide
  // alert at once.
  alert: z.number().min(0).default(10),
  units: z.enum(["F", "C"]).default("F"),
  // Homebridge's own certificate is often self-signed; it is checked only
  // when this is true.
  verify_tls: z.boolean().default(false),
  // Seconds between checks.
  every: z.number().min(5).default(15),
});

export type AccessoryKind =
  | "lock"
  | "garage"
  | "door"
  | "window"
  | "blinds"
  | "contact"
  | "leak"
  | "smoke"
  | "co"
  | "motion"
  | "temperature"
  | "humidity"
  | "thermostat"
  | "light"
  | "switch"
  | "outlet"
  | "fan";

export type Accessory = {
  id: string;
  name: string;
  kind: AccessoryKind;
  // What it is doing, in words: "Locked", "Open", "72°", "40%".
  state: string;
  // On, open, unlocked, or detecting: drawn lit.
  on: boolean;
  // Open, unlocked or detecting something that may need someone: drawn in clay.
  attention: boolean;
  // When Marquee first saw it in this state, as an ISO time.
  since: string;
  // False when the state was already so at Marquee's first look, so a restart
  // does not read as a door opening.
  changed: boolean;
  // A second, smaller line: a thermostat's "Heating to 70°".
  detail?: string;
  // A light's brightness, 0 to 100.
  level?: number;
  // A low battery, as the accessory reports it.
  battery?: boolean;
};

export type HomebridgeData = {
  rooms: Array<{ name: string; accessories: Accessory[] }>;
};
