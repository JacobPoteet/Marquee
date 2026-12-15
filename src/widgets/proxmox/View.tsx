import type { ViewProps } from "../views.ts";
import type { ProxmoxData, Usage } from "./schema.ts";
import { ScrollText } from "../ScrollText.tsx";

// A use above this turns its bar clay.
const HIGH = 0.9;

// "12 running" beside the tile's name.
export function ProxmoxSummary({ state }: ViewProps<"proxmox">) {
  const data = state?.data as ProxmoxData | undefined;
  if (!data) return null;
  return <span className="pve-summary">{data.guests.running} running</span>;
}

// CPU, memory and the fullest storage as bars, guests counted underneath,
// and a clay line for any node that is offline.
export function Proxmox({ widget, state }: ViewProps<"proxmox">) {
  const data = state?.data as ProxmoxData | undefined;
  if (!data) return null;
  const offline = data.nodes.filter((n) => !n.online);
  const perNode = widget.size === "large" && data.nodes.length > 1;

  if (widget.size === "small") {
    return (
      <a className="pve pve-small" href={widget.url} target="_blank" rel="noreferrer">
        <span className="pve-pair">
          <Big label="CPU" share={data.cpu} />
          <Big label="memory" share={share(data.memory)} />
        </span>
        {offline.length > 0 && <span className="pve-offline">{offline.map((n) => n.name).join(", ")} offline</span>}
      </a>
    );
  }

  return (
    <a className={`pve pve-${widget.size}`} href={widget.url} target="_blank" rel="noreferrer">
      <span className="pve-bars">
        <Bar label="CPU" value={data.cpu} detail={`${percent(data.cpu)}`} />
        <Bar label="Memory" value={share(data.memory)} detail={of(data.memory)} />
        {data.storage && (
          <Bar
            label={widget.size === "tall" ? "Storage" : `Storage, ${data.storage.name}`}
            hint={data.storage.name}
            value={share(data.storage)}
            detail={of(data.storage)}
          />
        )}
      </span>
      {perNode && (
        <span className="pve-nodes">
          {data.nodes.map((node) => (
            <span key={node.name} className={`pve-node${node.online ? "" : " is-offline"}`}>
              <span className="pve-node-name">{node.name}</span>
              <span className="pve-node-detail">{node.online ? `CPU ${percent(node.cpu)}, memory ${percent(share(node.memory))}` : "offline"}</span>
            </span>
          ))}
        </span>
      )}
      <span className="pve-foot">
        {offline.length > 0 && !perNode && <span className="pve-offline">{offline.map((n) => n.name).join(", ")} offline. </span>}
        {data.guests.running} {data.guests.running === 1 ? "guest" : "guests"} running, {data.guests.stopped} stopped
      </span>
    </a>
  );
}

function Bar({ label, value, detail, hint }: { label: string; value: number; detail: string; hint?: string }) {
  const high = value >= HIGH;
  return (
    <span className={`pve-bar${high ? " is-high" : ""}`} title={hint}>
      <span className="pve-bar-label">
        <ScrollText className="pve-bar-name">{label}</ScrollText>
        <span className="pve-bar-detail">{detail}</span>
      </span>
      <span className="pve-track" role="meter" aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <span style={{ width: `${Math.min(100, value * 100)}%` }} />
      </span>
    </span>
  );
}

function Big({ label, share: value }: { label: string; share: number }) {
  return (
    <span className={`pve-big${value >= HIGH ? " is-high" : ""}`}>
      <span className="pve-big-number">{percent(value)}</span>
      <span className="pve-big-label">{label}</span>
    </span>
  );
}

const share = (u: Usage) => (u.total ? u.used / u.total : 0);
const percent = (value: number) => `${Math.round(value * 100)}%`;

// "29.5 of 32.0 GiB", naming the unit once when both share it.
function of(usage: Usage): string {
  const used = bytes(usage.used);
  const total = bytes(usage.total);
  const unit = (s: string) => s.split(" ")[1];
  return unit(used) === unit(total) ? `${used.split(" ")[0]} of ${total}` : `${used} of ${total}`;
}

// Proxmox reports bytes; show binary units, as Proxmox itself does.
function bytes(value: number): string {
  const units = ["B", "KiB", "MiB", "GiB", "TiB", "PiB"];
  let v = value;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}
