import type { CSSProperties } from "react";
import type { Icon } from "./conditions.ts";

// How much an icon moves. "full" is for a lone icon (the tile's now, the
// clock); "subtle" for a row of them, where only rain, snow and fog stir;
// "still" draws the plain figure. weather.css holds the motion, and a screen
// that asks for reduced motion gets the still figure whatever this says.
export type Motion = "full" | "subtle" | "still";

// Line icons on a 24-unit grid, drawn in the tile's ink. Clear and partly
// cloudy switch to a moon at night. Every moving part rests where the still
// drawing puts it. `phase` (in seconds) starts the loop part way through, so
// a row of like icons does not move in step.
export function WeatherIcon({
  icon,
  day = true,
  className,
  motion = "still",
  phase = 0,
}: {
  icon: Icon;
  day?: boolean;
  className?: string;
  motion?: Motion;
  phase?: number;
}) {
  const classes = ["wx-icon", `wx-icon-${icon}`, motion !== "still" && `wx-motion-${motion}`, className].filter(Boolean).join(" ");
  const style = phase ? ({ "--wx-phase": `${-phase}s` } as CSSProperties) : undefined;
  return (
    <svg className={classes} style={style} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths(icon, day, motion === "full")}
    </svg>
  );
}

const cloud = "M7 18h10a4 4 0 0 0 .6-7.96A6 6 0 0 0 6.1 11 3.5 3.5 0 0 0 7 18z";
const smallCloud = "M8.5 19h8a3.2 3.2 0 0 0 .5-6.37A4.8 4.8 0 0 0 7.8 13.4 2.8 2.8 0 0 0 8.5 19z";
const moon = "M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z";

function sun(cx: number, cy: number, r: number, ray: number) {
  const rays = Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI) / 4;
    const x1 = cx + Math.cos(a) * (r + 1.6);
    const y1 = cy + Math.sin(a) * (r + 1.6);
    const x2 = cx + Math.cos(a) * (r + 1.6 + ray);
    const y2 = cy + Math.sin(a) * (r + 1.6 + ray);
    return <path key={i} d={`M${x1.toFixed(2)} ${y1.toFixed(2)}L${x2.toFixed(2)} ${y2.toFixed(2)}`} />;
  });
  return (
    <>
      <circle cx={cx} cy={cy} r={r} />
      <g className="wx-rays">{rays}</g>
    </>
  );
}

function drops(kind: "drizzle" | "rain" | "snow" | "storm") {
  if (kind === "snow") {
    return [8, 12, 16].map((x, i) => <circle key={x} className="wx-flake" cx={x} cy={i === 1 ? 21.5 : 20.5} r={0.6} fill="currentColor" />);
  }
  if (kind === "storm") return <path className="wx-bolt" d="M12.5 17.5 10.5 21h3l-2 3" />;
  const len = kind === "drizzle" ? 1 : 2.2;
  return [8.5, 12.5, 16.5].map((x) => <path key={x} className="wx-drop" d={`M${x} 19.5l-0.6 ${len}`} />);
}

function paths(icon: Icon, day: boolean, stars: boolean) {
  switch (icon) {
    case "clear":
      if (day) return sun(12, 12, 4, 2.2);
      return (
        <>
          <path className="wx-moon" d={moon} />
          {/* Two stars in the moon's hollow, only while it moves: the still
              figure is the moon alone. */}
          {stars && (
            <g className="wx-stars" fill="currentColor" stroke="none">
              <circle className="wx-star" cx={17.5} cy={5} r={0.55} />
              <circle className="wx-star" cx={20.5} cy={9} r={0.45} />
            </g>
          )}
        </>
      );
    case "partly":
      return (
        <>
          {day ? sun(9, 8.5, 3, 1.5) : <path className="wx-moon" d="M14 9.2A5 5 0 1 1 7.6 3a4 4 0 0 0 6.4 6.2z" />}
          <path className="wx-cloud" d={smallCloud} />
        </>
      );
    case "cloudy":
      return <path className="wx-cloud" d={cloud} />;
    case "fog":
      return (
        <>
          <path className="wx-cloud" d="M7 14h10a4 4 0 0 0 .6-7.96A6 6 0 0 0 6.1 7 3.5 3.5 0 0 0 7 14z" />
          <path className="wx-mist" d="M4 18h16" />
          <path className="wx-mist" d="M6 21h12" />
        </>
      );
    default:
      return (
        <>
          <path className="wx-cloud" d="M7 16h10a4 4 0 0 0 .6-7.96A6 6 0 0 0 6.1 9 3.5 3.5 0 0 0 7 16z" />
          {drops(icon)}
        </>
      );
  }
}
