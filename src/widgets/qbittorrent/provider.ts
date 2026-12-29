import type { Provider } from "../provider.ts";
import type { WidgetOf } from "../schemas.ts";
import type { ClientStatus, Download, QbittorrentData } from "./schema.ts";

type Qbittorrent = WidgetOf<"qbittorrent">;
type Client = Qbittorrent["clients"][number];

// The tile lists at most this many downloads, fastest first.
const ACTIVE_LIMIT = 6;
// qBittorrent's ETA for "no estimate".
const NO_ETA = 8640000;

type Torrent = { name: string; state: string; progress: number; dlspeed: number; eta: number };
type TransferInfo = { dl_info_speed: number; up_info_speed: number };

const failedClient = (data: unknown, path: string[]): string | null => {
  const client = (data as QbittorrentData).clients[Number(path[1])];
  return client && !client.ok ? client.error : null;
};

export const qbittorrentProvider: Provider<Qbittorrent> = {
  every: (widget) => widget.every * 1000,
  secret: ["clients.*.password", "clients.*.username"],
  keys: [
    { path: "clients.*.username", env: "QB_USERNAME", label: "qBittorrent username", from: "The Web UI's username. Leave it if the Web UI lets this PC in without a login.", optional: true, plain: true, failed: failedClient },
    { path: "clients.*.password", env: "QB_PASSWORD", label: "qBittorrent password", from: "The Web UI's password, from qBittorrent's Options, Web UI.", optional: true, failed: failedClient },
  ],
  activity: {
    level: (_widget, data) => ((data as QbittorrentData).active.length > 0 ? "active" : "quiet"),
    settle: 30_000,
    // One download fits a wide tile with its whole name; more want large.
    grow: (_widget, data) => ((data as QbittorrentData).active.length === 1 ? "wide" : undefined),
  },
  // Nothing downloading: a standby widget may have the tile.
  idle: (_widget, data) => (data as QbittorrentData).active.length === 0,
  async fetch(widget, signal, memory): Promise<QbittorrentData> {
    const results = await Promise.all(widget.clients.map((client) => readClient(client, signal, memory)));
    const clients = results.map((r) => r.status);
    if (clients.every((c) => !c.ok)) {
      const first = clients[0] as { name: string; error: string };
      throw new Error(clients.length === 1 ? first.error : `${first.name}: ${first.error}`);
    }
    const active = results
      .flatMap((r) => r.active)
      .sort((a, b) => b.speed - a.speed || b.progress - a.progress)
      .slice(0, ACTIVE_LIMIT);
    let down = 0;
    let up = 0;
    for (const c of clients) {
      if (c.ok) {
        down += c.down;
        up += c.up;
      }
    }
    return { clients, down, up, active };
  },
};

async function readClient(client: Client, signal: AbortSignal, memory: Map<string, unknown>): Promise<{ status: ClientStatus; active: Download[] }> {
  try {
    const session = new Session(client, signal, memory);
    const [transfer, torrents] = await Promise.all([
      session.get<TransferInfo>("api/v2/transfer/info"),
      session.get<Torrent[]>("api/v2/torrents/info"),
    ]);
    const downloading = torrents.filter((t) => t.progress < 1 && !t.state.startsWith("paused") && !t.state.startsWith("stopped"));
    const status: ClientStatus = {
      ok: true,
      name: client.name,
      down: transfer.dl_info_speed,
      up: transfer.up_info_speed,
      leeching: torrents.filter((t) => t.progress < 1).length,
      seeding: torrents.filter((t) => t.progress >= 1).length,
    };
    const active = downloading.map((t) => ({
      name: t.name,
      client: client.name,
      progress: t.progress,
      speed: t.dlspeed,
      eta: t.eta >= NO_ETA || t.eta < 0 || t.dlspeed === 0 ? null : t.eta,
    }));
    return { status, active };
  } catch (error) {
    return { status: { ok: false, name: client.name, error: error instanceof Error ? error.message : "Request failed" }, active: [] };
  }
}

// Calls the Web UI with the session cookie kept in memory. The first call
// goes out without one, which works when the Web UI lets this server in
// without a login; a 403 means log in and try once more.
class Session {
  #client: Client;
  #signal: AbortSignal;
  #memory: Map<string, unknown>;
  #key: string;

  constructor(client: Client, signal: AbortSignal, memory: Map<string, unknown>) {
    this.#client = client;
    this.#signal = signal;
    this.#memory = memory;
    this.#key = `sid ${client.url}`;
  }

  async get<T>(path: string): Promise<T> {
    let response = await this.#send(path, this.#memory.get(this.#key) as string | undefined);
    if (response.status === 403) {
      await response.body?.cancel();
      response = await this.#send(path, await this.#login());
    }
    if (!response.ok) throw new Error(await refusal(response));
    return (await response.json()) as T;
  }

  #url(path: string): URL {
    const base = this.#client.url.endsWith("/") ? this.#client.url : `${this.#client.url}/`;
    return new URL(path, base);
  }

  async #send(path: string, sid: string | undefined, init: RequestInit = {}): Promise<Response> {
    try {
      return await fetch(this.#url(path), {
        ...init,
        signal: this.#signal,
        headers: { accept: "application/json", ...(sid ? { cookie: `SID=${sid}` } : {}), ...init.headers },
      });
    } catch (error) {
      if (this.#signal.aborted) throw new Error("No answer in time");
      const code = (error as { cause?: { code?: string } }).cause?.code;
      throw new Error(code === "ECONNREFUSED" ? "Refused the connection" : code === "ENOTFOUND" ? "Name not found" : "Can't reach it");
    }
  }

  // Shares a login between the two calls of one check.
  #login(): Promise<string> {
    const pending = this.#memory.get(`${this.#key} login`) as Promise<string> | undefined;
    if (pending) return pending;
    const login = this.#doLogin().finally(() => this.#memory.delete(`${this.#key} login`));
    this.#memory.set(`${this.#key} login`, login);
    return login;
  }

  async #doLogin(): Promise<string> {
    const { username, password } = this.#client;
    if (username === undefined || password === undefined) {
      throw new Error("Needs a login: add username and password, or let this server bypass authentication");
    }
    const response = await this.#send("api/v2/auth/login", undefined, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ username, password }),
    });
    if (response.status === 403) throw new Error("Banned this address after too many failed logins");
    if (!response.ok) throw new Error(await refusal(response));
    const text = (await response.text()).trim();
    const sid = /SID=([^;]+)/.exec(response.headers.get("set-cookie") ?? "")?.[1];
    if (text === "Fails." || !sid) throw new Error("Username or password refused");
    this.#memory.set(this.#key, sid);
    return sid;
  }
}

// What qBittorrent said, as plainly as it said it: "Answered 401: Unauthorized".
// A 401 on every call usually means the Web UI's Host header validation does
// not list the name Marquee uses to reach it.
async function refusal(response: Response): Promise<string> {
  const body = (await response.text().catch(() => "")).trim();
  const said = body && body.length <= 80 && !body.startsWith("<") ? `: ${body}` : "";
  const hint = response.status === 401 ? ". Check Host header validation in the Web UI settings" : "";
  return `Answered ${response.status}${said}${hint}`;
}
