import { useEffect, useState } from "react";
import type { ViewProps } from "../views.ts";
import type { HomelabData, ServiceStatus } from "./schema.ts";
import { ScrollText } from "../ScrollText.tsx";
import { useFit } from "../useFit.ts";
import { motion } from "motion/react";
import { arrive, press } from "../press.tsx";
import { transition } from "../../client/springs.ts";

type Service = ViewProps<"homelab">["widget"]["services"][number];
type Row = { service: Service; status: ServiceStatus | undefined };

function rows(props: ViewProps<"homelab">): Row[] {
  const data = props.state?.data as HomelabData | undefined;
  return props.widget.services.map((service, i) => ({ service, status: data?.services[i] }));
}

// "All 11 up" in olive, or "10 of 11 up" in clay, beside the tile's name.
export function HomelabSummary(props: ViewProps<"homelab">) {
  const all = rows(props);
  const up = all.filter((row) => row.status?.up).length;
  const healthy = up === all.length;
  return (
    <span className={`lab-summary ${healthy ? "is-up" : "is-down"}`}>
      {healthy ? (all.length === 1 ? "Up" : `All ${all.length} up`) : `${up} of ${all.length} up`}
    </span>
  );
}

// Quiet, the tile is a set of links with a green dot each. A service that goes
// down climbs out of that set into a clay card that says what is wrong and for
// how long. A tall or large tile lists the rest with their last checks.
export function Homelab(props: ViewProps<"homelab">) {
  const all = rows(props);
  const down = all.filter((row) => row.status && !row.status.up);
  const roomy = props.widget.size === "tall" || props.widget.size === "large";
  const rest = all.filter((row) => !down.includes(row));
  const fit = useFit<HTMLDivElement>();

  return (
    <div className="lab" ref={fit}>
      {down.length > 0 && (
        <div className="lab-alerts">
          {down.map((row) => (
            <Alert key={row.service.name} row={row} />
          ))}
        </div>
      )}
      {roomy ? (
        <ul className="lab-rows">
          {rest.map((row) => (
            <li key={row.service.name}>
              <a className="lab-row" href={row.service.url} target="_blank" rel="noreferrer">
                <ServiceIcon service={row.service} />
                <ScrollText className="lab-row-name">{row.service.name}</ScrollText>
                <History status={row.status} />
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="lab-chips">
          {rest.map((row) => (
            <li key={row.service.name}>
              <motion.a {...press} className="lab-chip" href={row.service.url} target="_blank" rel="noreferrer">
                <motion.span key={row.status?.since ?? "unchecked"} className="lab-dot" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={transition("pop")} />
                <ServiceIcon service={row.service} />
                {row.service.name}
              </motion.a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Alert({ row }: { row: Row }) {
  const now = useNow(30_000);
  const since = row.status ? Date.parse(row.status.since) : now;
  const minutes = Math.floor((now - since) / 60_000);
  const age = minutes < 1 ? "Down just now" : minutes < 60 ? `Down for ${minutes} min` : `Down for ${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  return (
    <motion.a {...arrive} whileTap={press.whileTap} className="lab-alert" href={row.service.url} target="_blank" rel="noreferrer">
      <span className="lab-alert-head">{row.service.name} is down</span>
      <span className="lab-alert-body">
        {row.status?.reason}. {age}.
      </span>
    </motion.a>
  );
}

// The last checks, oldest on the left, as a strip of bars: olive for up,
// clay for down. Empty slots stay pale until the history fills.
function History({ status }: { status: ServiceStatus | undefined }) {
  const history = status?.history ?? [];
  const slots = Array.from({ length: 24 }, (_, i) => history[i - (24 - history.length)]);
  const label = status ? (status.up ? `Up${status.ms !== undefined ? `, ${status.ms} ms` : ""}` : `Down: ${status.reason}`) : "Not checked yet";
  return (
    <span className="lab-history" role="img" aria-label={label} title={label}>
      {slots.map((up, i) => (
        <span key={i} className={up === undefined ? "" : up ? "is-up" : "is-down"} />
      ))}
    </span>
  );
}

function ServiceIcon({ service }: { service: Service }) {
  const [failed, setFailed] = useState(false);
  if (!service.icon || failed) return null;
  const src = /^https?:\/\//.test(service.icon) ? service.icon : `/api/icons/${encodeURIComponent(service.icon)}`;
  return <img className="lab-icon" src={src} alt="" loading="lazy" onError={() => setFailed(true)} />;
}

function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
