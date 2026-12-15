import { z } from "zod";
import { placement } from "../placement.ts";

// Proxmox VE through an API token. Make one under Datacenter, Permissions,
// API Tokens, and give it the PVEAuditor role on / so it can only read.
// `token_id` looks like marquee@pve!wall; keep `token_secret` in .env.
export const proxmoxSchema = z.object({
  type: z.literal("proxmox"),
  ...placement("tall"),
  title: z.string().default("Proxmox"),
  url: z.url(),
  token_id: z.string().regex(/^[^@\s]+@[^!\s]+![^\s]+$/, "token_id looks like user@realm!name"),
  token_secret: z.string().min(1),
  // Proxmox ships a self-signed certificate, so it is not checked unless
  // this is true.
  verify_tls: z.boolean().default(false),
  // Storage to show, by name such as local-lvm. Default: the fullest one.
  storage: z.string().optional(),
  // Seconds between checks.
  every: z.number().min(5).default(15),
});

export type Usage = { used: number; total: number };

export type ProxmoxData = {
  // Summed across online nodes. CPU is a share from 0 to 1.
  cpu: number;
  memory: Usage;
  storage: (Usage & { name: string }) | null;
  nodes: Array<{ name: string; online: boolean; cpu: number; memory: Usage }>;
  guests: { running: number; stopped: number };
};
