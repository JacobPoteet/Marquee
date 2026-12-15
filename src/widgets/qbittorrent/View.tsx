import type { ViewProps } from "../views.ts";
import type { Download, QbittorrentData } from "./schema.ts";
import { Fill } from "../press.tsx";

// Quiet, the tile is one word, "Idle", and how much is seeding. While
// anything downloads it shows the speed big and the downloads under it with
// their progress. A client that can't connect gets a clay line at the foot
// with qBittorrent's own reason.
export function Qbittorrent({ widget, state }: ViewProps<"qbittorrent">) {
  const data = state?.data as QbittorrentData | undefined;
  if (!data) return null;

  const ok = data.clients.filter((c) => c.ok);
  const failed = data.clients.filter((c) => !c.ok);
  const seeding = ok.reduce((n, c) => n + c.seeding, 0);
  const busy = data.active.length > 0 || data.down > 0;
  // A small tile has room for the speed alone; a wide one for a download or
  // two beside it, and a large one for every download under it.
  const room = widget.size === "large" ? data.active.length : widget.size === "wide" ? 2 : 0;
  // Link the tile's main figure to the only client, or the first one up.
  const home = widget.clients.find((c) => c.name === ok[0]?.name)?.url ?? widget.clients[0]!.url;

  return (
    <div className={`qb qb-${widget.size}`}>
      <a className="qb-figure" href={home} target="_blank" rel="noreferrer">
        {busy ? (
          <>
            <span className="qb-number">{speed(data.down).value}</span>
            <span className="qb-sub">
              {speed(data.down).unit} down, {data.active.length} active
              {data.up > 0 ? `, ${format(data.up)} up` : ""}
            </span>
          </>
        ) : (
          <>
            <span className="qb-number">Idle</span>
            <span className="qb-sub">
              {seeding.toLocaleString()} seeding{data.up > 0 ? `, ${format(data.up)} up` : ""}
            </span>
          </>
        )}
      </a>
      {room > 0 && data.active.length > 0 && (
        <ul className="qb-list">
          {data.active.slice(0, room).map((download) => (
            <Item key={`${download.client}${download.name}`} download={download} showClient={widget.clients.length > 1} />
          ))}
        </ul>
      )}
      {failed.length > 0 && (
        <ul className="qb-failed">
          {failed.map((client) => (
            <li key={client.name}>
              <a
                href={widget.clients.find((c) => c.name === client.name)?.url}
                target="_blank"
                rel="noreferrer"
                title={"error" in client ? client.error : undefined}
              >
                <strong>{client.name} isn't answering.</strong> {"error" in client ? client.error : ""}
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Item({ download, showClient }: { download: Download; showClient: boolean }) {
  const percent = Math.floor(download.progress * 100);
  const detail = [
    `${percent}%`,
    download.eta === null ? "stalled" : `${duration(download.eta)} left`,
    showClient ? download.client : null,
  ].filter(Boolean);
  return (
    <li className="qb-item">
      {/* The whole name, wrapped, rather than a line that scrolls. */}
      <span className="qb-item-name" title={download.name}>
        {download.name}
      </span>
      <span className="qb-bar" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={download.name}>
        <Fill share={percent / 100} />
      </span>
      <span className="qb-item-detail">{detail.join(", ")}</span>
    </li>
  );
}

// 14.2 MB/s splits into the big "14.2" and the small "MB/s".
function speed(bytes: number): { value: string; unit: string } {
  const units = ["B/s", "KB/s", "MB/s", "GB/s"];
  let value = bytes;
  let i = 0;
  while (value >= 1000 && i < units.length - 1) {
    value /= 1000;
    i += 1;
  }
  return { value: value >= 100 || i === 0 ? Math.round(value).toString() : value.toFixed(1), unit: units[i]! };
}

function format(bytes: number): string {
  const { value, unit } = speed(bytes);
  return `${value} ${unit}`;
}

function duration(seconds: number): string {
  if (seconds < 60) return "under a minute";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h ${minutes % 60} min`;
  return `${Math.round(hours / 24)} days`;
}
