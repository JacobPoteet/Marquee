import type { ViewProps } from "../views.ts";
import type { PiholeData } from "./schema.ts";
import { Num } from "../Num.tsx";
import { Fill } from "../press.tsx";

// The share of queries blocked, big, with the counts under it and a bar per
// hour of blocked queries. Blocking switched off is the one thing worth a
// colour: it says so in clay, since a low share then means nothing.
export function Pihole({ widget, state }: ViewProps<"pihole">) {
  const data = state?.data as PiholeData | undefined;
  if (!data) return null;
  const href = widget.url.replace(/\/?$/, "").replace(/(\/admin)?$/, "/admin/");
  const chart = widget.size !== "small";
  const foot = widget.size === "tall" || widget.size === "large";

  return (
    <a className={`hole hole-${widget.size}`} href={href} target="_blank" rel="noreferrer">
      <span className="hole-figure">
        <span className="hole-percent">
          <Num value={data.percent / 100} format={{ style: "percent", maximumFractionDigits: data.percent < 10 ? 1 : 0, minimumFractionDigits: data.percent < 10 ? 1 : 0 }} />
        </span>
        <span className="hole-sub">
          {data.blocked.toLocaleString()} of {data.total.toLocaleString()} queries blocked in the last 24 hours
        </span>
        {!data.blocking && <span className="hole-off">Blocking is switched off</span>}
      </span>
      {chart && <Bars hourly={data.hourly} />}
      {foot && (
        <span className="hole-span" aria-hidden="true">
          <span>24 h ago</span>
          <span>Now</span>
        </span>
      )}
      {foot && <span className="hole-foot">{data.domains.toLocaleString()} domains blocklisted</span>}
    </a>
  );
}

function Bars({ hourly }: { hourly: number[] }) {
  const max = Math.max(1, ...hourly);
  return (
    <span className="hole-bars" role="img" aria-label="Blocked queries per hour over the last 24 hours">
      {hourly.map((count, i) => (
        <Fill key={i} axis="y" share={Math.max(0.04, count / max)} delay={i * 0.025} title={`${count.toLocaleString()} blocked, ${i === 23 ? "this hour" : `${23 - i} h ago`}`} />
      ))}
    </span>
  );
}
