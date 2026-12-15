import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseConfig } from "../../server/config.ts";
import { exampleWithWidget } from "../example.ts";
import type { WidgetOf } from "../schemas.ts";
import { arrange, CHANGED_MS, level, read, type Seen, type Service } from "./accessories.ts";
import { homebridgeProvider } from "./provider.ts";
import type { HomebridgeData } from "./schema.ts";

// A fake Homebridge UI. The first path step picks its behaviour:
//   ui        login with marquee / secret; "otp" is a user with two-factor
//   noauth    the UI's login switched off
//   secure    Homebridge without accessory control, so accessories are refused
let server: Server;
let base = "";
const logins: string[] = [];
let expired = false;
let services: Service[] = [];

const svc = (aid: number, type: string, serviceName: string, values: Record<string, unknown>, uniqueId = `${type}-${aid}-${serviceName}`): Service => ({
  aid,
  type,
  serviceName,
  uniqueId,
  values,
  instance: { username: "0E:AA" },
});

const layout = [
  { name: "Entry", services: [{ uniqueId: "lock-1" }, { uniqueId: "door-2" }] },
  { name: "Living Room", services: [{ uniqueId: "lamp-3", customName: "Reading Lamp" }, { uniqueId: "hidden-4", hidden: true }] },
];

beforeAll(async () => {
  server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://x");
    const [, mode, ...rest] = url.pathname.split("/");
    const path = rest.join("/");
    const json = (status: number, body: unknown) => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (path === "api/auth/noauth" && request.method === "POST") {
      logins.push(`${mode}:noauth`);
      return mode === "noauth" ? json(201, { access_token: "tok", token_type: "Bearer", expires_in: 28800 }) : json(401, { message: "Unauthorized", statusCode: 401 });
    }
    if (path === "api/auth/login" && request.method === "POST") {
      let body = "";
      for await (const chunk of request) body += chunk;
      const { username, password } = JSON.parse(body) as { username: string; password: string };
      logins.push(`${mode}:${username}`);
      if (password !== "secret") return json(403, { message: "Forbidden", statusCode: 403 });
      if (username === "otp") return json(412, { message: "2FA Code Required", statusCode: 412 });
      expired = false;
      return json(201, { access_token: "tok", token_type: "Bearer", expires_in: 28800 });
    }
    if (request.headers.authorization !== "Bearer tok" || expired) return json(401, { message: "Unauthorized", statusCode: 401 });
    if (path === "api/accessories" && mode === "secure") return json(400, { message: "Homebridge must be running in insecure mode to access accessories.", statusCode: 400 });
    if (path === "api/accessories") return json(200, services);
    if (path === "api/accessories/layout") return json(200, layout);
    json(404, { message: "Not found", statusCode: 404 });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterAll(() => {
  server.close();
});

function widget(fields: string) {
  const result = parseConfig(`pages: [{ name: Home, widgets: [{ type: homebridge, ${fields} }] }]`, { HOMEBRIDGE_PASSWORD: "secret" });
  if (!result.ok) throw new Error(result.errors.join("; "));
  return { widget: result.config.pages[0]!.widgets[0] as WidgetOf<"homebridge">, client: result.clientConfig };
}

const run = async (w: WidgetOf<"homebridge">, memory = new Map<string, unknown>()) =>
  (await homebridgeProvider.fetch(w, new AbortController().signal, memory)) as HomebridgeData;

const home = () => [
  svc(1, "LockMechanism", "Front Lock", { LockCurrentState: 1, LockTargetState: 1 }, "lock-1"),
  svc(2, "ContactSensor", "Front Door", { ContactSensorState: 0 }, "door-2"),
  svc(3, "Lightbulb", "Lamp", { On: true, Brightness: 40 }, "lamp-3"),
  svc(4, "Switch", "Hidden Switch", { On: false }, "hidden-4"),
  svc(5, "TemperatureSensor", "Attic", { CurrentTemperature: 21.5 }),
  // A UniFi doorbell: its camera, motion sensor and ring all stay off.
  svc(9, "CameraRTPStreamManagement", "Doorbell", {}),
  svc(9, "MotionSensor", "Doorbell Motion", { MotionDetected: true }),
  svc(9, "Doorbell", "Doorbell", {}),
];

describe("homebridge provider", () => {
  it("logs in once, reads accessories into the UI's rooms, and leaves out cameras and hidden ones", async () => {
    services = home();
    logins.length = 0;
    const memory = new Map<string, unknown>();
    const data = await run(widget(`url: "${base}/ui", username: marquee, password: "\${HOMEBRIDGE_PASSWORD}"`).widget, memory);
    await run(widget(`url: "${base}/ui", username: marquee, password: secret`).widget, memory);
    expect(logins).toEqual(["ui:marquee"]);
    expect(data.rooms.map((r) => [r.name, r.accessories.map((a) => `${a.name}: ${a.state}`)])).toEqual([
      ["Entry", ["Front Lock: Locked", "Front Door: Closed"]],
      ["Living Room", ["Reading Lamp: 40%"]],
      ["Other", ["Attic: 71°"]],
    ]);
  });

  it("logs in again when the token expires", async () => {
    services = home();
    const memory = new Map<string, unknown>();
    const w = widget(`url: "${base}/ui", username: marquee, password: secret`).widget;
    await run(w, memory);
    logins.length = 0;
    expired = true;
    expect((await run(w, memory)).rooms).toHaveLength(3);
    expect(logins).toEqual(["ui:marquee"]);
  });

  it("takes a token without a login when the UI's login is off", async () => {
    services = home();
    expect((await run(widget(`url: "${base}/noauth"`).widget)).rooms).toHaveLength(3);
  });

  it("names a refused password, two-factor sign-in, a login that is needed, and accessory control switched off", async () => {
    await expect(run(widget(`url: "${base}/ui", username: marquee, password: wrong`).widget)).rejects.toThrow("Username or password refused");
    await expect(run(widget(`url: "${base}/ui", username: otp, password: secret`).widget)).rejects.toThrow(/two-factor/);
    await expect(run(widget(`url: "${base}/ui"`).widget)).rejects.toThrow(/asks for a login/);
    await expect(run(widget(`url: "${base}/secure", username: marquee, password: secret`).widget)).rejects.toThrow(/Enable UI Accessory Control/);
  });

  it("never sends the password to the screen", () => {
    const { client } = widget(`url: "${base}/ui", username: marquee, password: plain-pass`);
    expect(JSON.stringify(client)).not.toContain("plain-pass");
  });

  it("parses the commented example in config.example once uncommented", () => {
    const result = parseConfig(exampleWithWidget("homebridge"), { HOMEBRIDGE_PASSWORD: "p" });
    expect(result.ok && result.config.pages[0]!.widgets.some((w) => w.type === "homebridge")).toBe(true);
  });
});

describe("homebridge accessories", () => {
  const options = { hide: [], units: "F" as const };

  it("puts each kind in words", () => {
    const say = (type: string, values: Record<string, unknown>, name = "X") => {
      const r = read(svc(1, type, name, values), name, "F");
      return r && `${r.kind} ${r.state}${r.detail ? ` (${r.detail})` : ""}${r.attention ? " !" : ""}`;
    };
    expect(say("LockMechanism", { LockCurrentState: 0 })).toBe("lock Unlocked !");
    expect(say("LockMechanism", { LockCurrentState: 2 })).toBe("lock Jammed !");
    expect(say("GarageDoorOpener", { CurrentDoorState: 0 })).toBe("garage Open !");
    expect(say("ContactSensor", { ContactSensorState: 1 }, "Kitchen Window")).toBe("window Open !");
    expect(say("WindowCovering", { CurrentPosition: 30 })).toBe("blinds 30% open");
    expect(say("LeakSensor", { LeakDetected: 1 })).toBe("leak Leak !");
    expect(say("Thermostat", { CurrentTemperature: 20, TargetTemperature: 22, CurrentHeatingCoolingState: 1 })).toBe("thermostat 68° (Heating to 72°)");
    expect(say("HumiditySensor", { CurrentRelativeHumidity: 41.6 })).toBe("humidity 42%");
    expect(say("Lightbulb", { On: false, Brightness: 80 })).toBe("light Off");
    expect(say("AirPurifier", {})).toBeNull();
  });

  it("keeps `only` and `hide` by name", () => {
    const seen: Seen = new Map();
    const names = (o: { only?: string[]; hide: string[] }) =>
      arrange(home(), [], { ...options, ...o }, seen, new Date())
        .rooms.flatMap((r) => r.accessories)
        .map((a) => a.name);
    expect(names({ only: ["front lock", "Attic"], hide: [] })).toEqual(["Front Lock", "Attic"]);
    expect(names({ hide: ["Lamp", "Hidden Switch", "Attic"] })).toEqual(["Front Lock", "Front Door"]);
  });

  it("is busy for two minutes after a door opens, and alerts once it has stood open past the limit", () => {
    const seen: Seen = new Map();
    const t0 = new Date("2026-12-15T18:00:00Z");
    const at = (minutes: number) => new Date(t0.getTime() + minutes * 60_000);
    const closed = [svc(2, "ContactSensor", "Front Door", { ContactSensorState: 0 })];
    const open = [svc(2, "ContactSensor", "Front Door", { ContactSensorState: 1 })];
    expect(level(arrange(closed, [], options, seen, t0), 10, t0.getTime())).toBe("quiet");
    const opened = arrange(open, [], options, seen, at(1));
    expect(level(opened, 10, at(1).getTime())).toBe("active");
    expect(level(opened, 10, at(1).getTime() + CHANGED_MS)).toBe("quiet");
    expect(level(arrange(open, [], options, seen, at(11)), 10, at(11).getTime())).toBe("alert");
    expect(level(arrange(open, [], options, seen, at(11)), 0, at(11).getTime())).toBe("quiet");
  });

  it("does not read a door already open at start as one that just opened, and alerts at once on a leak", () => {
    const t0 = new Date("2026-12-15T18:00:00Z");
    const first = arrange([svc(2, "ContactSensor", "Front Door", { ContactSensorState: 1 })], [], options, new Map(), t0);
    expect(first.rooms[0]!.accessories[0]!.changed).toBe(false);
    expect(level(first, 10, t0.getTime())).toBe("quiet");
    const leak = arrange([svc(6, "LeakSensor", "Basement", { LeakDetected: 1 })], [], options, new Map(), t0);
    expect(level(leak, 0, t0.getTime())).toBe("alert");
  });
});
