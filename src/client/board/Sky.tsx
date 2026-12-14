import type { CSSProperties } from "react";
import type { DashboardConfig } from "../../shared/schema.ts";
import { skyAt } from "./sky.ts";
import { useNow } from "./useNow.ts";

// The backdrop. With no background image it is a sky that follows the local
// time, with a sun or moon glow moving along an arc, so the screen never sits
// still long enough to burn in.
export function Sky({ config }: { config: DashboardConfig | null }) {
  const now = useNow(60_000);
  const sky = skyAt(now);
  const background = config?.background;
  const style = {
    "--sky-top": sky.top,
    "--sky-horizon": sky.horizon,
    "--glow-x": `${sky.x}%`,
    "--glow-y": `${sky.y}%`,
    "--bg-image": background?.image ? `url("${background.image}")` : "none",
    "--bg-blur": `${background?.blur ?? 0}px`,
    "--bg-dim": String(background?.dim ?? 0.4),
  } as CSSProperties;
  return (
    <div className={`sky sky-${sky.body}${background?.image ? " sky-photo" : ""}`} style={style} aria-hidden="true">
      <div className="sky-glow" />
      <div className="sky-haze" />
    </div>
  );
}
