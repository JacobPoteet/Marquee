import { useEffect, useState, type CSSProperties } from "react";
import { widgetId } from "../../shared/schema.ts";
import type { ViewProps } from "../views.ts";
import { live } from "./events.ts";
import type { Camera, CameraEvent, EventKind, ProtectData } from "./schema.ts";

const NOUN: Record<EventKind, string> = {
  ring: "Doorbell",
  person: "Person",
  vehicle: "Vehicle",
  animal: "Animal",
  package: "Package",
  motion: "Motion",
};

// The clock the tile reads event ages against, ticking every few seconds.
function useNow(every = 5_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(id);
  }, [every]);
  return now;
}

function ago(then: string, now: number): string {
  const seconds = Math.max(0, Math.round((now - Date.parse(then)) / 1000));
  if (seconds < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  return `${minutes} min ago`;
}

// What happened, in words: "Doorbell rang just now", "Person 2 min ago".
function said(event: CameraEvent, now: number): string {
  if (event.kind === "ring") return `Doorbell rang ${ago(event.start, now)}`;
  if (event.end === undefined) return `${NOUN[event.kind]} now`;
  return `${NOUN[event.kind]} ${ago(event.start, now)}`;
}

// Beside the tile's name: what is happening and where, in clay; or how many
// cameras are up, in olive, unless one is down.
export function ProtectSummary({ state }: ViewProps<"protect">) {
  const now = useNow();
  const data = state?.data as ProtectData | undefined;
  if (!data) return null;
  const busy = data.cameras.find(
    (c) => c.id === data.featured && c.event && live(c.event, now),
  );
  if (busy?.event) {
    const what =
      busy.event.kind === "ring"
        ? `Doorbell at ${busy.name}`
        : `${NOUN[busy.event.kind]} at ${busy.name}`;
    return <span className="lab-summary is-down">{what}</span>;
  }
  const down = data.cameras.filter((c) => !c.online);
  if (down.length === 1)
    return <span className="lab-summary is-down">{down[0]!.name} offline</span>;
  if (down.length > 1)
    return <span className="lab-summary is-down">{down.length} offline</span>;
  return null;
}

// The featured camera big, the rest smaller beside or below it. A snapshot
// swaps in place as the next arrives, so the picture never blanks. While a
// camera sees something, or the doorbell rings, it takes the big frame, its
// edge goes clay and a caption says what and when.
export function Protect({ widget, state, page, index }: ViewProps<"protect">) {
  const now = useNow();
  const data = state?.data as ProtectData | undefined;
  if (!data) return null;
  if (data.cameras.length === 0)
    return <p className="cam-empty">No cameras to show</p>;

  const asset = (name: string) =>
    `/api/widgets/${widgetId(page, index)}/assets/${name}`;
  const featured =
    data.cameras.find((c) => c.id === data.featured) ?? data.cameras[0]!;
  // A small tile shows the featured camera alone. A large one sets up to
  // three more in a row below it, those with a picture first, and lists what
  // the cameras saw in the room that is left.
  const thumbs =
    widget.size === "large"
      ? data.cameras
          .filter((c) => c !== featured)
          .sort((a, b) => Number(b.online) - Number(a.online))
          .slice(0, 3)
      : [];
  const names = new Map(data.cameras.map((c) => [c.id, c.name]));

  return (
    <div
      className={`cam cam-${widget.size}`}
      style={{ "--cam-count": thumbs.length } as CSSProperties}
    >
      <Shot
        camera={featured}
        src={featured.snapshot && asset(featured.snapshot)}
        now={now}
        big
      />
      {thumbs.length > 0 && (
        <ul className="cam-thumbs">
          {thumbs.map((camera) => (
            <li key={camera.id}>
              <Shot
                camera={camera}
                src={camera.snapshot && asset(camera.snapshot)}
                now={now}
              />
            </li>
          ))}
        </ul>
      )}
      {widget.size === "large" && (
        <ul className="cam-recent" aria-label="Recently seen">
          {data.recent.length === 0 ? (
            <li className="cam-recent-empty">No rings or detections lately</li>
          ) : (
            data.recent.map((seen) => (
              <li key={`${seen.camera}${seen.start}`}>
                <span className="cam-recent-what">
                  {seen.kind === "ring" ? "Doorbell rang" : NOUN[seen.kind]}
                </span>
                <span className="cam-recent-where">
                  {names.get(seen.camera) ?? "A camera"}
                </span>
                <span className="cam-recent-when">{ago(seen.start, now)}</span>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

function Shot({
  camera,
  src,
  now,
  big = false,
}: {
  camera: Camera;
  src: string | null;
  now: number;
  big?: boolean;
}) {
  const hot = camera.event !== undefined && live(camera.event, now);
  return (
    <figure
      className={`cam-shot ${big ? "is-big" : ""} ${hot ? "is-live" : ""} ${camera.online ? "" : "is-offline"}`}
    >
      {camera.online && src ? (
        <img src={src} alt="" draggable={false} />
      ) : (
        <span className="cam-blank">
          {camera.online ? "Waiting for a picture" : "Offline"}
        </span>
      )}
      <figcaption>
        <span className="cam-name">{camera.name}</span>
        {hot && camera.event && big && (
          <span className="cam-event">{said(camera.event, now)}</span>
        )}
      </figcaption>
      {/* A small frame has room for the word alone, in its top corner. */}
      {hot && camera.event && !big && (
        <span className="cam-event is-corner">{NOUN[camera.event.kind]}</span>
      )}
    </figure>
  );
}
