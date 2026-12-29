import http from "node:http";
import https from "node:https";
import type { Provider } from "../provider.ts";
import type { WidgetOf } from "../schemas.ts";
import { arrange, level, type LayoutRoom, type Seen, type Service } from "./accessories.ts";
import type { HomebridgeData } from "./schema.ts";

type Homebridge = WidgetOf<"homebridge">;

export const homebridgeProvider: Provider<Homebridge> = {
  every: (widget) => widget.every * 1000,
  secret: ["password"],
  keys: [
    { path: "password", env: "HOMEBRIDGE_PASSWORD", label: "Homebridge password", from: "The password of the Homebridge UI user named in this widget's settings. Leave it if the UI's login is off.", optional: true },
  ],
  // Busy for two minutes after a door, window or lock changes; an alert while
  // one stays open or unlocked past `alert` minutes, or a sensor finds a leak,
  // smoke or carbon monoxide.
  activity: {
    level: (widget, data, now) => level(data as HomebridgeData, widget.alert, now),
    settle: 60_000,
  },
  // On a still wall, a larger tile shows every room.
  spotlight: { has: (_widget, data) => (data as HomebridgeData).rooms.some((room) => room.accessories.length > 0) },
  async fetch(widget, signal, memory): Promise<HomebridgeData> {
    const api = new Api(widget, signal, memory);
    const [services, layout] = await Promise.all([
      api.get<Service[]>("api/accessories"),
      api.get<LayoutRoom[]>("api/accessories/layout").catch(() => [] as LayoutRoom[]),
    ]);
    let seen = memory.get("seen") as Seen | undefined;
    if (!seen) memory.set("seen", (seen = new Map()));
    return arrange(Array.isArray(services) ? services : [], Array.isArray(layout) ? layout : [], widget, seen, new Date());
  },
};

type Answer = { status: number; body: string };

// Calls the UI's API with a token kept in the widget's memory. The UI hands
// out tokens that last its session timeout, eight hours by default; a 401
// means it expired, so Marquee logs in once more and asks again.
class Api {
  #widget: Homebridge;
  #signal: AbortSignal;
  #memory: Map<string, unknown>;

  constructor(widget: Homebridge, signal: AbortSignal, memory: Map<string, unknown>) {
    this.#widget = widget;
    this.#signal = signal;
    this.#memory = memory;
  }

  async get<T>(path: string): Promise<T> {
    let token = (this.#memory.get("token") as string | undefined) ?? (await this.#login());
    let answer = await this.#send("GET", path, token);
    if (answer.status === 401) {
      this.#memory.delete("token");
      token = await this.#login();
      answer = await this.#send("GET", path, token);
    }
    if (answer.status === 400 && /insecure mode/i.test(answer.body)) {
      throw new Error("Accessory control is off: turn on Enable UI Accessory Control in Homebridge's Startup & Environment settings, then restart it");
    }
    if (answer.status < 200 || answer.status >= 300) throw new Error(`Answered ${answer.status}${message(answer.body)}`);
    try {
      return JSON.parse(answer.body) as T;
    } catch {
      throw new Error("Answered with something other than JSON");
    }
  }

  // Both calls of one check share a login.
  #login(): Promise<string> {
    const pending = this.#memory.get("login") as Promise<string> | undefined;
    if (pending) return pending;
    const login = this.#doLogin().finally(() => this.#memory.delete("login"));
    this.#memory.set("login", login);
    return login;
  }

  async #doLogin(): Promise<string> {
    const { username, password } = this.#widget;
    const answer =
      username === undefined
        ? await this.#send("POST", "api/auth/noauth")
        : await this.#send("POST", "api/auth/login", undefined, { username, password: password ?? "" });
    if (username === undefined && answer.status === 401) throw new Error("The Homebridge UI asks for a login: add username and password");
    if (answer.status === 403 || answer.status === 401) throw new Error("Username or password refused");
    if (answer.status === 412) throw new Error("This user has two-factor sign-in; give Marquee a UI user without it");
    if (answer.status === 429) throw new Error("Too many logins; the Homebridge UI is making Marquee wait");
    if (answer.status < 200 || answer.status >= 300) throw new Error(`Login answered ${answer.status}${message(answer.body)}`);
    const token = (JSON.parse(answer.body) as { access_token?: string }).access_token;
    if (!token) throw new Error("The Homebridge UI gave no token");
    this.#memory.set("token", token);
    return token;
  }

  // node:https rather than fetch, so a self-signed certificate can be allowed
  // for this one request without turning checks off for the whole process.
  #send(method: "GET" | "POST", path: string, token?: string, body?: unknown): Promise<Answer> {
    const base = this.#widget.url.endsWith("/") ? this.#widget.url : `${this.#widget.url}/`;
    const url = new URL(path, base);
    const client = url.protocol === "https:" ? https : http;
    const signal = this.#signal;
    const payload = body === undefined ? undefined : JSON.stringify(body);
    return new Promise((resolve, reject) => {
      const request = client.request(
        url,
        {
          method,
          signal,
          rejectUnauthorized: this.#widget.verify_tls,
          headers: {
            accept: "application/json",
            ...(token ? { authorization: `Bearer ${token}` } : {}),
            ...(payload !== undefined ? { "content-type": "application/json", "content-length": Buffer.byteLength(payload) } : {}),
          },
        },
        (response) => {
          // The line dropped part way through the answer.
          response.on("error", reject);
          let text = "";
          response.setEncoding("utf8");
          response.on("data", (chunk: string) => {
            text += chunk;
          });
          response.on("end", () => resolve({ status: response.statusCode ?? 0, body: text }));
        },
      );
      request.on("error", (error: Error & { code?: string }) => {
        if (signal.aborted) return reject(new Error("No answer in time"));
        const reason: Record<string, string> = {
          ECONNREFUSED: "Refused the connection",
          ENOTFOUND: "Name not found",
          DEPTH_ZERO_SELF_SIGNED_CERT: "Self-signed certificate; set verify_tls: false",
          SELF_SIGNED_CERT_IN_CHAIN: "Self-signed certificate; set verify_tls: false",
          UNABLE_TO_VERIFY_LEAF_SIGNATURE: "Certificate not trusted; set verify_tls: false",
        };
        reject(new Error(reason[error.code ?? ""] ?? "Can't reach the Homebridge UI"));
      });
      request.end(payload);
    });
  }
}

// The UI's errors are NestJS's { statusCode, message }.
function message(body: string): string {
  try {
    const parsed = JSON.parse(body) as { message?: unknown };
    return typeof parsed.message === "string" ? `: ${parsed.message}` : "";
  } catch {
    return "";
  }
}
