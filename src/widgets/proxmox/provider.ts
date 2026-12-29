import https from "node:https";
import http from "node:http";
import type { Provider } from "../provider.ts";
import type { WidgetOf } from "../schemas.ts";
import type { ProxmoxData } from "./schema.ts";

type Proxmox = WidgetOf<"proxmox">;

type Resource = {
  type: string;
  node?: string;
  status?: string;
  template?: number;
  cpu?: number;
  maxcpu?: number;
  mem?: number;
  maxmem?: number;
  disk?: number;
  maxdisk?: number;
  storage?: string;
  shared?: number;
};

const HOT = 0.9;

export const proxmoxProvider: Provider<Proxmox> = {
  every: (widget) => widget.every * 1000,
  secret: ["token_secret", "token_id"],
  keys: [
    { path: "token_id", env: "PROXMOX_TOKEN_ID", label: "Proxmox token ID", from: "In Proxmox, open Datacenter, Permissions, API Tokens and add one with the PVEAuditor role on /. Its ID looks like marquee@pve!wall.", plain: true },
    { path: "token_secret", env: "PROXMOX_TOKEN_SECRET", label: "Proxmox token secret", from: "Proxmox shows the secret once, as you make the token." },
  ],
  // CPU or memory above 90% for 5 min, until 2 min under.
  activity: {
    level: (_widget, data) => {
      const { cpu, memory } = data as ProxmoxData;
      return cpu > HOT || (memory.total > 0 && memory.used / memory.total > HOT) ? "alert" : "quiet";
    },
    rise: 5 * 60_000,
    settle: 2 * 60_000,
  },
  async fetch(widget, signal): Promise<ProxmoxData> {
    const resources = await get<Resource[]>(widget, "api2/json/cluster/resources", signal);
    return summarise(resources, widget.storage);
  },
};

export function summarise(resources: Resource[], storageName?: string): ProxmoxData {
  const nodes = resources
    .filter((r) => r.type === "node")
    .map((r) => ({
      name: r.node ?? "node",
      online: r.status === "online",
      cpu: r.cpu ?? 0,
      maxcpu: r.maxcpu ?? 0,
      memory: { used: r.mem ?? 0, total: r.maxmem ?? 0 },
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const online = nodes.filter((n) => n.online);
  const cores = online.reduce((n, node) => n + node.maxcpu, 0);
  // CPU weighted by cores, so a big node counts for more than a small one.
  const cpu = cores ? online.reduce((n, node) => n + node.cpu * node.maxcpu, 0) / cores : 0;
  const memory = online.reduce((m, node) => ({ used: m.used + node.memory.used, total: m.total + node.memory.total }), { used: 0, total: 0 });

  const guests = resources.filter((r) => (r.type === "qemu" || r.type === "lxc") && !r.template);
  // A shared storage appears once per node; count it once.
  const storages = new Map<string, { name: string; used: number; total: number }>();
  for (const r of resources) {
    if (r.type !== "storage" || r.status !== "available" || !r.maxdisk || !r.storage) continue;
    const key = r.shared ? r.storage : `${r.node}/${r.storage}`;
    storages.set(key, { name: r.storage, used: r.disk ?? 0, total: r.maxdisk });
  }
  const pool = [...storages.values()];
  const storage = storageName
    ? (pool.find((s) => s.name === storageName) ?? null)
    : (pool.sort((a, b) => b.used / b.total - a.used / a.total)[0] ?? null);

  return {
    cpu,
    memory,
    storage,
    nodes: nodes.map((node) => ({ name: node.name, online: node.online, cpu: node.cpu, memory: node.memory })),
    guests: {
      running: guests.filter((g) => g.status === "running").length,
      stopped: guests.filter((g) => g.status !== "running").length,
    },
  };
}

// node:https rather than fetch, so a self-signed certificate can be allowed
// for this one request without turning checks off for the whole process.
function get<T>(widget: Proxmox, path: string, signal: AbortSignal): Promise<T> {
  const base = widget.url.endsWith("/") ? widget.url : `${widget.url}/`;
  const url = new URL(path, base);
  const client = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const request = client.request(
      url,
      {
        method: "GET",
        signal,
        rejectUnauthorized: widget.verify_tls,
        headers: { authorization: `PVEAPIToken=${widget.token_id}=${widget.token_secret}`, accept: "application/json" },
      },
      (response) => {
        // The line dropped part way through the answer.
        response.on("error", reject);
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => {
          body += chunk;
        });
        response.on("end", () => {
          const status = response.statusCode ?? 0;
          if (status === 401) return reject(new Error("Token refused: check token_id and token_secret"));
          if (status === 403) return reject(new Error("Token lacks permission: give it PVEAuditor on /"));
          if (status < 200 || status >= 300) return reject(new Error(`Answered ${status}${response.statusMessage ? `: ${response.statusMessage}` : ""}`));
          try {
            resolve((JSON.parse(body) as { data: T }).data);
          } catch {
            reject(new Error("Answered with something other than JSON"));
          }
        });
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
      reject(new Error(reason[error.code ?? ""] ?? error.message ?? "Request failed"));
    });
    request.end();
  });
}
