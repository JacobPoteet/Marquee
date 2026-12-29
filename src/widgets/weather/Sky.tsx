import { useId, useMemo, type CSSProperties, type ReactNode } from "react";
import type { Icon } from "./conditions.ts";

// The weather now as a small line drawing in the tile's ink, the same hand
// as the forecast icons (Icon.tsx) grown to a scene: the sun, a cloud or
// two drifting, rain as dashes, snow as turning asterisks, and the bolt
// flickering in front in clay, the one colour, kept for trouble. A cloud
// hides what is behind it through a mask cut a little wider than its
// outline, so lines stop short of it rather than crossing it. Everything
// moves in CSS (.sky in weather.css) on transform and opacity only, and every
// part rests where the still drawing puts it, so with reduced motion the
// scene stands as composed. The scene is 120 by 90 units.

export type Intensity = "light" | "moderate" | "heavy";

const W = 120;
const H = 90;

// The outlines Icon.tsx draws on its 24-unit grid, scaled into the scene.
// Scaling the numbers rather than the element keeps every stroke one width.
function cloudPath(x: number, y: number, s: number) {
  const n = (v: number) => +(v * s).toFixed(2);
  const X = (v: number) => +(x + v * s).toFixed(2);
  const Y = (v: number) => +(y + v * s).toFixed(2);
  return `M${X(7)} ${Y(18)}h${n(10)}a${n(4)} ${n(4)} 0 0 0 ${n(0.6)} ${n(-7.96)}A${n(6)} ${n(6)} 0 0 0 ${X(6.1)} ${Y(11)} ${n(3.5)} ${n(3.5)} 0 0 0 ${X(7)} ${Y(18)}z`;
}

function moonPath(x: number, y: number, s: number) {
  const n = (v: number) => +(v * s).toFixed(2);
  const X = (v: number) => +(x + v * s).toFixed(2);
  const Y = (v: number) => +(y + v * s).toFixed(2);
  return `M${X(20)} ${Y(14.5)}A${n(8)} ${n(8)} 0 1 1 ${X(9.5)} ${Y(4)}a${n(6.5)} ${n(6.5)} 0 0 0 ${n(10.5)} ${n(10.5)}z`;
}

// A cloud: where it sits (top-left of the 24-unit box) and how big, and how
// it drifts. `by` is how far either side of its resting place it wanders.
type CloudSpec = { x: number; y: number; s: number; drift: number; by: number };

const CLOUDS: Partial<Record<Icon, CloudSpec[]>> = {
  partly: [{ x: 28, y: 6, s: 3.4, drift: 10, by: 3 }],
  cloudy: [
    { x: -2, y: -4, s: 3, drift: 13, by: 4 },
    { x: 28, y: 10, s: 3.6, drift: 9, by: 4 },
  ],
};
// Rain, snow and storms fall from one big cloud.
const DECK: CloudSpec = { x: 8, y: -16, s: 4.2, drift: 11, by: 2.5 };

// Drops and flakes per scene, by how hard it comes down.
const FALL_COUNT: Record<"drizzle" | "rain" | "snow" | "storm", Record<Intensity, number>> = {
  drizzle: { light: 6, moderate: 9, heavy: 12 },
  rain: { light: 8, moderate: 12, heavy: 16 },
  storm: { light: 12, moderate: 14, heavy: 18 },
  snow: { light: 5, moderate: 8, heavy: 11 },
};

// Where falling things start and end, in scene units. They start inside the
// cloud, which hides them until they leave its base.
const FALL_TOP = 48;
const FALL_BOTTOM = 88;
const FALL_LEFT = 32;
const FALL_RIGHT = 88;

export function Sky({ icon, day = true, intensity = "moderate", className }: { icon: Icon; day?: boolean; intensity?: Intensity; className?: string }) {
  const id = useId().replace(/:/g, "");
  const scene = useMemo(() => compose(icon, day, intensity, id), [icon, day, intensity, id]);
  return (
    <svg
      className={["sky", `sky-${icon}`, day ? "sky-day" : "sky-night", className].filter(Boolean).join(" ")}
      viewBox={`0 0 ${W} ${H}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {scene}
    </svg>
  );
}

function compose(icon: Icon, day: boolean, intensity: Intensity, id: string): ReactNode {
  // The same scene every time for the same weather, so a re-render never
  // reshuffles the drops.
  const random = seeded(`${icon}-${day}-${intensity}`);
  const falls = icon === "drizzle" || icon === "rain" || icon === "storm" || icon === "snow";
  const clouds = falls ? [DECK] : (CLOUDS[icon] ?? []);
  const front = clouds.at(-1);
  const behind = clouds.slice(0, -1);
  const mask = `${id}-behind`;

  // Everything behind the front cloud, which the front cloud hides.
  const back: ReactNode[] = [];
  if (icon === "clear") back.push(day ? <Sun key="sun" cx={60} cy={45} r={15} /> : <Night key="night" random={random} moon={[24, 6, 3]} stars={5} />);
  if (icon === "partly") back.push(day ? <Sun key="sun" cx={42} cy={32} r={11} /> : <Night key="night" random={random} moon={[12, 2, 2.2]} stars={4} />);
  behind.forEach((cloud, i) => back.push(<Cloud key={`cloud-${i}`} spec={cloud} />));
  if (icon === "drizzle" || icon === "rain" || icon === "storm") back.push(<Rain key="rain" count={FALL_COUNT[icon][intensity]} random={random} kind={icon} />);
  if (icon === "snow") back.push(<Snow key="snow" count={FALL_COUNT.snow[intensity]} random={random} />);

  return (
    <>
      {front && (
        <defs>
          <mask id={mask} maskUnits="userSpaceOnUse" x="0" y="0" width={W} height={H}>
            <rect width={W} height={H} fill="#fff" stroke="none" />
            {/* The cut is wider than the outline, so what passes behind
                stops a little short of the line. */}
            <Cloud spec={front} cut />
          </mask>
        </defs>
      )}
      <g mask={front ? `url(#${mask})` : undefined}>{back}</g>
      {front && <Cloud spec={front} />}
      {icon === "fog" && <Fog />}
      {icon === "storm" && <polyline className="sky-bolt" points="62,56 54,70 62,70 56,84" />}
    </>
  );
}

function Cloud({ spec, cut = false }: { spec: CloudSpec; cut?: boolean }) {
  // The loop starts half way through, where the cloud rests.
  const style = { "--sky-drift": `${spec.drift}s`, "--sky-by": `${spec.by}px`, "--sky-start": `${-spec.drift / 2}s` } as CSSProperties;
  const d = cloudPath(spec.x, spec.y, spec.s);
  return (
    <g className="sky-drift" style={style}>
      {cut ? <path d={d} fill="#000" stroke="#000" strokeWidth={10} /> : <path className="sky-cloud" d={d} />}
    </g>
  );
}

function Sun({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  const inner = r + 0.47 * r;
  const outer = r + r;
  const rays = Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI) / 4;
    const p = (rad: number) => `${(cx + Math.cos(a) * rad).toFixed(2)} ${(cy + Math.sin(a) * rad).toFixed(2)}`;
    return <path key={i} d={`M${p(inner)}L${p(outer)}`} />;
  });
  return (
    <g className="sky-sun">
      <g className="sky-turn">
        <g className="sky-rays">{rays}</g>
      </g>
      <circle cx={cx} cy={cy} r={r} />
    </g>
  );
}

function Night({ random, moon, stars }: { random: () => number; moon: [x: number, y: number, s: number]; stars: number }) {
  const twinkles = Array.from({ length: stars }, (_, i) => {
    const x = 10 + random() * 100;
    const y = 8 + random() * 48;
    const k = 2.2 + random() * 1.4;
    const style = { "--sky-twinkle": `${2 + random() * 3}s`, "--sky-start": `${-random() * 4}s` } as CSSProperties;
    return <path key={i} className="sky-star" d={`M${(x - k).toFixed(2)} ${y.toFixed(2)}h${(k * 2).toFixed(2)}M${x.toFixed(2)} ${(y - k).toFixed(2)}v${(k * 2).toFixed(2)}`} style={style} />;
  });
  return (
    <>
      {twinkles}
      <path className="sky-moon" d={moonPath(...moon)} />
    </>
  );
}

function Fog() {
  const lines = [
    { y: 26, x1: 16, x2: 94 },
    { y: 40, x1: 24, x2: 104 },
    { y: 54, x1: 16, x2: 94 },
    { y: 68, x1: 24, x2: 104 },
  ];
  return (
    <g className="sky-fog">
      {lines.map((line, i) => {
        const drift = 6 + i * 1.7;
        const style = { "--sky-drift": `${drift}s`, "--sky-by": `${i % 2 ? -6 : 6}px`, "--sky-start": `${-drift / 2}s` } as CSSProperties;
        return (
          <g key={i} className="sky-drift" style={style}>
            <path d={`M${line.x1} ${line.y}H${line.x2}`} strokeDasharray="18 7 4 7" />
          </g>
        );
      })}
    </g>
  );
}

function Rain({ count, random, kind }: { count: number; random: () => number; kind: "drizzle" | "rain" | "storm" }) {
  const drops = Array.from({ length: count }, (_, i) => {
    const x = FALL_LEFT + random() * (FALL_RIGHT - FALL_LEFT);
    const y = FALL_TOP + random() * (FALL_BOTTOM - FALL_TOP - 6);
    const fall = kind === "drizzle" ? 1.8 + random() * 0.6 : kind === "storm" ? 0.6 + random() * 0.2 : 0.9 + random() * 0.3;
    // Drizzle falls as dots: a line with no length and a round cap.
    const length = kind === "drizzle" ? 0 : kind === "storm" ? 8 : 6;
    // Wind leans the rain; a storm leans it hard.
    const lean = kind === "storm" ? 0.4 : kind === "rain" ? 0.25 : 0.1;
    const fromY = FALL_TOP - y;
    const toY = FALL_BOTTOM - y;
    const style = {
      "--sky-fall": `${fall}s`,
      "--sky-start": `${-((y - FALL_TOP) / (FALL_BOTTOM - FALL_TOP)) * fall}s`,
      "--sky-x0": `${-fromY * lean}px`,
      "--sky-y0": `${fromY}px`,
      "--sky-x1": `${-toY * lean}px`,
      "--sky-y1": `${toY}px`,
    } as CSSProperties;
    return <path key={i} className="sky-drop" d={`M${x.toFixed(2)} ${y.toFixed(2)}l${(-length * lean).toFixed(2)} ${length}`} style={style} />;
  });
  return <g className={`sky-rain sky-rain-${kind}`}>{drops}</g>;
}

function Snow({ count, random }: { count: number; random: () => number }) {
  const flakes = Array.from({ length: count }, (_, i) => {
    const x = FALL_LEFT + random() * (FALL_RIGHT - FALL_LEFT);
    const y = FALL_TOP + random() * (FALL_BOTTOM - FALL_TOP - 4);
    const fall = 5 + random() * 3;
    const r = 3 + random() * 0.8;
    const fromY = FALL_TOP - y;
    const toY = FALL_BOTTOM - y;
    const style = {
      "--sky-fall": `${fall}s`,
      "--sky-start": `${-((y - FALL_TOP) / (FALL_BOTTOM - FALL_TOP)) * fall}s`,
      "--sky-y0": `${fromY}px`,
      "--sky-y1": `${toY}px`,
      "--sky-spin": `${6 + random() * 5}s`,
    } as CSSProperties;
    // Three strokes through the middle make an asterisk.
    const arms = [0, 60, 120].map((deg) => {
      const a = (deg * Math.PI) / 180;
      const dx = Math.cos(a) * r;
      const dy = Math.sin(a) * r;
      return `M${(x - dx).toFixed(2)} ${(y - dy).toFixed(2)}L${(x + dx).toFixed(2)} ${(y + dy).toFixed(2)}`;
    });
    return (
      <g key={i} className="sky-flake" style={style}>
        <path className="sky-flake-body" d={arms.join("")} />
      </g>
    );
  });
  return <g className="sky-snow">{flakes}</g>;
}

// A small seeded generator (mulberry32), so a scene lays out the same on
// every screen and every render.
function seeded(text: string): () => number {
  let seed = 0;
  for (let i = 0; i < text.length; i++) seed = (Math.imul(31, seed) + text.charCodeAt(i)) | 0;
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
