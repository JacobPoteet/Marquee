import type { Provider } from "../provider.ts";
import type { WidgetOf } from "../schemas.ts";
import type { PiholeData } from "./schema.ts";

type Pihole = WidgetOf<"pihole">;

type Summary = { queries?: { total?: number; blocked?: number; percent_blocked?: number }; gravity?: { domains_being_blocked?: number } };
type History = { history?: Array<{ timestamp: number; blocked?: number }> };
type Blocking = { blocking?: string };
type Auth = { session?: { valid?: boolean; sid?: string | null; message?: string } };

export const piholeProvider: Provider<Pihole> = {
  every: (widget) => widget.every * 1000,
  secret: ["password"],
  keys: [
    { path: "password", env: "PIHOLE_PASSWORD", label: "Pi-hole password", from: "The web password, or an app password from Settings, Web interface / API. Leave it if the Pi-hole has none.", optional: true },
  ],
  async fetch(widget, signal, memory): Promise<PiholeData> {
    const api = new Api(widget, signal, memory);
    const [summary, history, blocking] = await Promise.all([
      api.get<Summary>("api/stats/summary"),
      api.get<History>("api/history").catch(() => ({ history: [] })),
      api.get<Blocking>("api/dns/blocking").catch(() => ({ blocking: "enabled" })),
    ]);
    const total = summary.queries?.total ?? 0;
    const blocked = summary.queries?.blocked ?? 0;
    return {
      total,
      blocked,
      percent: summary.queries?.percent_blocked ?? (total ? (blocked / total) * 100 : 0),
      domains: summary.gravity?.domains_being_blocked ?? 0,
      blocking: blocking.blocking !== "disabled",
      hourly: hourly(history.history ?? [], Date.now()),
    };
  },
};

// Pi-hole keeps 10-minute buckets; the tile draws one bar per hour, ending
// with the current hour.
export function hourly(buckets: Array<{ timestamp: number; blocked?: number }>, now: number): number[] {
  const hour = 3600;
  const end = Math.floor(now / 1000 / hour) * hour;
  const bars = new Array<number>(24).fill(0);
  for (const bucket of buckets) {
    const slot = 23 - Math.floor((end - Math.floor(bucket.timestamp / hour) * hour) / hour);
    if (slot >= 0 && slot < 24) bars[slot]! += bucket.blocked ?? 0;
  }
  return bars;
}

// Calls the v6 API with a session id kept in the widget's memory, so the
// Pi-hole sees one session rather than one per check. Pi-hole allows only a
// few sessions at once.
class Api {
  #widget: Pihole;
  #signal: AbortSignal;
  #memory: Map<string, unknown>;

  constructor(widget: Pihole, signal: AbortSignal, memory: Map<string, unknown>) {
    this.#widget = widget;
    this.#signal = signal;
    this.#memory = memory;
  }

  async get<T>(path: string): Promise<T> {
    let response = await this.#send(path, this.#memory.get("sid") as string | undefined);
    if (response.status === 401) {
      await response.body?.cancel();
      response = await this.#send(path, await this.#login());
    }
    if (response.status === 404 && path === "api/stats/summary") {
      throw new Error("No v6 API here. Marquee reads Pi-hole v6; check the URL or upgrade Pi-hole");
    }
    if (!response.ok) throw new Error(await refusal(response));
    return (await response.json()) as T;
  }

  #url(path: string): URL {
    const base = this.#widget.url.replace(/\/admin\/?$/, "");
    return new URL(path, base.endsWith("/") ? base : `${base}/`);
  }

  async #send(path: string, sid: string | undefined, init: RequestInit = {}): Promise<Response> {
    try {
      return await fetch(this.#url(path), {
        ...init,
        signal: this.#signal,
        headers: { accept: "application/json", ...(sid ? { "x-ftl-sid": sid } : {}), ...init.headers },
      });
    } catch (error) {
      if (this.#signal.aborted) throw new Error("No answer in time");
      const code = (error as { cause?: { code?: string } }).cause?.code;
      throw new Error(code === "ECONNREFUSED" ? "Refused the connection" : code === "ENOTFOUND" ? "Name not found" : "Can't reach Pi-hole");
    }
  }

  // The three calls of one check share a login.
  #login(): Promise<string> {
    const pending = this.#memory.get("login") as Promise<string> | undefined;
    if (pending) return pending;
    const login = this.#doLogin().finally(() => this.#memory.delete("login"));
    this.#memory.set("login", login);
    return login;
  }

  async #doLogin(): Promise<string> {
    if (this.#widget.password === undefined) throw new Error("Needs a password: add the web or app password");
    const response = await this.#send("api/auth", undefined, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: this.#widget.password }),
    });
    if (response.status === 429) throw new Error("Too many logins; Pi-hole is making Marquee wait");
    const body = (await response.json().catch(() => ({}))) as Auth;
    if (response.status === 401 || body.session?.valid === false) {
      throw new Error(/password/i.test(body.session?.message ?? "") || response.status === 401 ? "Password refused" : (body.session?.message ?? "Login refused"));
    }
    if (!response.ok) throw new Error(`Answered ${response.status}`);
    const sid = body.session?.sid;
    if (!sid) throw new Error("Pi-hole gave no session");
    this.#memory.set("sid", sid);
    return sid;
  }
}

// Pi-hole v6 errors are { error: { key, message } }.
async function refusal(response: Response): Promise<string> {
  const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
  return body?.error?.message ? `Answered ${response.status}: ${body.error.message}` : `Answered ${response.status}`;
}
