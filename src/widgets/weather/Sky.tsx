import { useId, useMemo, type CSSProperties, type ReactNode } from "react";
import type { Icon } from "./conditions.ts";

// A small living sky for the weather now: clouds at three depths drifting
// past at their own speeds, rain and snow falling from them, the sun's glow
// or the moon and stars behind. Everything moves in CSS (.sky in styles.css)
// on transform and opacity only, and every part is drawn where it rests at
// the start of its loop, so with reduced motion the scene stands still as
// composed. The scene is 120 by 90 units and fades out at its sides, so a
// cloud drifts in and out rather than popping.

export type Intensity = "light" | "moderate" | "heavy";

const W = 120;
const H = 90;

type Layer = "back" | "mid" | "front";

// Seconds for a cloud to cross the scene, by depth: farther clouds are
// slower, as they would be.
const CROSS: Record<Layer, number> = { back: 90, mid: 60, front: 40 };
const SCALE: Record<Layer, number> = { back: 0.42, mid: 0.56, front: 0.72 };

// Three cloud outlines in a 100-wide box, base at the bottom.
const SHAPES = [
  { h: 56, d: "M18 56C6 56 0 48 0 40C0 31 7 24 16 24C17 13 27 5 39 5C48 5 56 10 60 18C63 16 67 15 71 15C83 15 92 24 92 35C97 37 100 42 100 47C100 52 96 56 90 56Z" },
  { h: 50, d: "M14 50C6 50 0 44 0 37C0 30 6 25 13 25C15 17 22 12 31 12C36 12 41 14 44 18C48 9 57 3 67 3C81 3 92 14 92 27C97 29 100 34 100 39C100 45 96 50 90 50Z" },
  { h: 60, d: "M20 60C9 60 0 52 0 42C0 32 8 24 18 24C20 11 31 2 45 2C58 2 68 10 71 21C73 20 76 20 78 20C90 20 100 29 100 40C100 51 91 60 80 60Z" },
];

type CloudSpec = { layer: Layer; x: number; y: number; shape: number; size?: number };

// Where each condition's clouds rest when the scene starts, left to right
// and back to front. x and y are the cloud's top-left in scene units.
const CLOUDS: Partial<Record<Icon, CloudSpec[]>> = {
  clear: [{ layer: "back", x: 78, y: 12, shape: 1, size: 0.8 }],
  partly: [
    { layer: "back", x: 70, y: 6, shape: 1 },
    { layer: "mid", x: 6, y: 30, shape: 2 },
    { layer: "front", x: 52, y: 34, shape: 0 },
  ],
  cloudy: [
    { layer: "back", x: -6, y: 4, shape: 1 },
    { layer: "back", x: 66, y: 2, shape: 2 },
    { layer: "mid", x: 30, y: 14, shape: 0 },
    { layer: "mid", x: 92, y: 22, shape: 1 },
    { layer: "front", x: -10, y: 32, shape: 2 },
    { layer: "front", x: 50, y: 38, shape: 0 },
  ],
  fog: [
    { layer: "back", x: 4, y: 6, shape: 1 },
    { layer: "back", x: 70, y: 10, shape: 0 },
    { layer: "mid", x: 36, y: 18, shape: 2 },
  ],
};
// Rain, snow and storms fall from a full deck of cloud.
const DECK: CloudSpec[] = [
  { layer: "back", x: -4, y: 2, shape: 1 },
  { layer: "back", x: 62, y: 0, shape: 2 },
  { layer: "mid", x: 24, y: 10, shape: 0 },
  { layer: "mid", x: 88, y: 14, shape: 1 },
  { layer: "front", x: -14, y: 22, shape: 2 },
  { layer: "front", x: 46, y: 26, shape: 0 },
];

// Drops and flakes per scene, by how hard it comes down.
const FALL_COUNT: Record<"drizzle" | "rain" | "snow" | "storm", Record<Intensity, number>> = {
  drizzle: { light: 8, moderate: 12, heavy: 16 },
  rain: { light: 14, moderate: 22, heavy: 32 },
  storm: { light: 24, moderate: 30, heavy: 36 },
  snow: { light: 14, moderate: 22, heavy: 32 },
};

// Where falling things start and end, in scene units.
const FALL_TOP = 46;
const FALL_BOTTOM = 92;

export function Sky({ icon, day = true, intensity = "moderate", className }: { icon: Icon; day?: boolean; intensity?: Intensity; className?: string }) {
  const id = useId().replace(/:/g, "");
  const scene = useMemo(() => compose(icon, day, intensity), [icon, day, intensity]);
  const dark = icon === "rain" || icon === "storm" || icon === "drizzle";
  return (
    <svg
      className={["sky", `sky-${icon}`, day ? "sky-day" : "sky-night", dark && "sky-dark", className].filter(Boolean).join(" ")}
      viewBox={`0 0 ${W} ${H}`}
      aria-hidden="true"
    >
      <defs>
        {/* The scene fades out at its sides, so clouds drift in and out. */}
        <linearGradient id={`${id}-fade`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.14" stopColor="#fff" stopOpacity="1" />
          <stop offset="0.86" stopColor="#fff" stopOpacity="1" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <mask id={`${id}-mask`} maskUnits="userSpaceOnUse" x="0" y="0" width={W} height={H}>
          <rect width={W} height={H} fill={`url(#${id}-fade)`} />
        </mask>
        <linearGradient id={`${id}-cloud`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" className="sky-cloud-top" />
          <stop offset="1" className="sky-cloud-base" />
        </linearGradient>
        <radialGradient id={`${id}-glow`}>
          <stop offset="0" className="sky-glow-in" />
          <stop offset="1" className="sky-glow-out" />
        </radialGradient>
        <radialGradient id={`${id}-sun`} cx="0.4" cy="0.38" r="0.7">
          <stop offset="0" className="sky-sun-in" />
          <stop offset="1" className="sky-sun-out" />
        </radialGradient>
        <radialGradient id={`${id}-flash`}>
          <stop offset="0" className="sky-flash-in" />
          <stop offset="1" className="sky-flash-out" />
        </radialGradient>
        <linearGradient id={`${id}-mist`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" className="sky-mist-edge" />
          <stop offset="0.3" className="sky-mist-mid" />
          <stop offset="0.7" className="sky-mist-mid" />
          <stop offset="1" className="sky-mist-edge" />
        </linearGradient>
      </defs>
      <g mask={`url(#${id}-mask)`}>
        {scene.stars}
        {scene.light(id)}
        {icon === "storm" && <Flash id={id} />}
        {scene.clouds(id)}
        {scene.mist(id)}
        {scene.falling}
        {icon === "storm" && <Bolt />}
      </g>
    </svg>
  );
}

type Scene = {
  stars: ReactNode;
  light: (id: string) => ReactNode;
  clouds: (id: string) => ReactNode;
  mist: (id: string) => ReactNode;
  falling: ReactNode;
};

function compose(icon: Icon, day: boolean, intensity: Intensity): Scene {
  // The same scene every time for the same weather, so a re-render never
  // reshuffles the drops.
  const random = seeded(`${icon}-${day}-${intensity}`);
  const clouds = CLOUDS[icon] ?? DECK;
  const open = icon === "clear" || icon === "partly";
  return {
    stars: !day && open ? <Stars random={random} /> : null,
    light: (id) => (open ? day ? <Sun id={id} partly={icon === "partly"} /> : <Moon id={id} partly={icon === "partly"} /> : null),
    clouds: (id) => (
      <g className="sky-clouds">
        {clouds.map((cloud, i) => (
          <Cloud key={i} id={id} spec={cloud} bob={4 + random() * 5} />
        ))}
      </g>
    ),
    mist: (id) => (icon === "fog" ? <Mist id={id} /> : null),
    falling:
      icon === "drizzle" || icon === "rain" || icon === "storm" ? (
        <Rain count={FALL_COUNT[icon][intensity]} random={random} kind={icon} />
      ) : icon === "snow" ? (
        <Snow count={FALL_COUNT.snow[intensity]} random={random} />
      ) : null,
  };
}

function Cloud({ id, spec, bob }: { id: string; spec: CloudSpec; bob: number }) {
  const shape = SHAPES[spec.shape]!;
  const scale = SCALE[spec.layer] * (spec.size ?? 1);
  const width = 100 * scale;
  // From just off the right edge to just off the left. The loop starts part
  // way through, at the cloud's resting x.
  const from = W + 4 - spec.x;
  const to = -(spec.x + width + 4);
  const cross = CROSS[spec.layer];
  const start = -(from / (from - to)) * cross;
  const style = { "--sky-from": `${from}px`, "--sky-to": `${to}px`, "--sky-cross": `${cross}s`, "--sky-start": `${start}s`, "--sky-bob": `${bob}s` } as CSSProperties;
  return (
    <g className={`sky-drift sky-${spec.layer}`} style={style}>
      <g className="sky-bob">
        <g transform={`translate(${spec.x} ${spec.y}) scale(${scale})`}>
          {/* A shadow under the cloud gives it a body. */}
          <path className="sky-cloud-shadow" d={shape.d} transform="translate(0 5)" />
          <path d={shape.d} fill={`url(#${id}-cloud)`} />
        </g>
      </g>
    </g>
  );
}

function Sun({ id, partly }: { id: string; partly: boolean }) {
  const cx = partly ? 40 : 60;
  const cy = partly ? 34 : 44;
  const r = partly ? 15 : 18;
  const rays = Array.from({ length: 12 }, (_, i) => {
    const a = (i * Math.PI) / 6;
    const inner = r + 5;
    const outer = r + 12;
    const side = 0.09;
    const p = (rad: number, ang: number) => `${(cx + Math.cos(ang) * rad).toFixed(2)} ${(cy + Math.sin(ang) * rad).toFixed(2)}`;
    return <path key={i} d={`M${p(inner, a - side)}L${p(outer, a)}L${p(inner, a + side)}Z`} />;
  });
  return (
    <g className="sky-sun">
      <circle className="sky-glow" cx={cx} cy={cy} r={r * 2.4} fill={`url(#${id}-glow)`} />
      <g className="sky-rays">{rays}</g>
      <circle cx={cx} cy={cy} r={r} fill={`url(#${id}-sun)`} />
    </g>
  );
}

function Moon({ id, partly }: { id: string; partly: boolean }) {
  const cx = partly ? 42 : 60;
  const cy = partly ? 34 : 42;
  const r = partly ? 13 : 15;
  return (
    <g className="sky-moon">
      <circle className="sky-glow" cx={cx} cy={cy} r={r * 2.6} fill={`url(#${id}-glow)`} />
      <g className="sky-moon-body">
        <mask id={`${id}-crescent`}>
          <circle cx={cx} cy={cy} r={r} fill="#fff" />
          <circle cx={cx + r * 0.55} cy={cy - r * 0.35} r={r * 0.9} fill="#000" />
        </mask>
        <circle className="sky-moon-face" cx={cx} cy={cy} r={r} mask={`url(#${id}-crescent)`} />
      </g>
    </g>
  );
}

function Stars({ random }: { random: () => number }) {
  const stars = Array.from({ length: 9 }, (_, i) => {
    const x = 8 + random() * 104;
    const y = 6 + random() * 58;
    const r = 1 + random() * 1.1;
    const style = { "--sky-twinkle": `${3 + random() * 5}s`, "--sky-start": `${-random() * 8}s` } as CSSProperties;
    return <circle key={i} className="sky-star" cx={x} cy={y} r={r} style={style} />;
  });
  return <g>{stars}</g>;
}

function Mist({ id }: { id: string }) {
  const bands = [
    { y: 44, w: 104, x: 4, t: 17 },
    { y: 56, w: 86, x: 26, t: 23 },
    { y: 67, w: 110, x: -6, t: 19 },
    { y: 78, w: 80, x: 14, t: 27 },
  ];
  return (
    <g className="sky-mist">
      {bands.map((band, i) => (
        <rect
          key={i}
          className="sky-mist-band"
          x={band.x}
          y={band.y}
          width={band.w}
          height={6}
          rx={3}
          fill={`url(#${id}-mist)`}
          style={{ "--sky-slide": `${band.t}s`, "--sky-start": `${-i * 5}s`, "--sky-dir": i % 2 ? "-1" : "1" } as CSSProperties}
        />
      ))}
    </g>
  );
}

function Rain({ count, random, kind }: { count: number; random: () => number; kind: "drizzle" | "rain" | "storm" }) {
  const drops = Array.from({ length: count }, (_, i) => {
    const x = 6 + random() * 112;
    const y = FALL_TOP + random() * (FALL_BOTTOM - FALL_TOP - 6);
    const fall = kind === "drizzle" ? 1.6 + random() * 0.8 : kind === "storm" ? 0.55 + random() * 0.25 : 0.75 + random() * 0.35;
    const length = kind === "drizzle" ? 3.5 : kind === "storm" ? 12 : 9;
    // Wind leans the rain; a storm leans it hard.
    const lean = kind === "storm" ? 0.45 : kind === "rain" ? 0.25 : 0.1;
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
    return <line key={i} className="sky-drop" x1={x} y1={y} x2={x - length * lean} y2={y + length} style={style} />;
  });
  return <g className={`sky-rain sky-rain-${kind}`}>{drops}</g>;
}

function Snow({ count, random }: { count: number; random: () => number }) {
  const flakes = Array.from({ length: count }, (_, i) => {
    const x = 4 + random() * 112;
    const y = FALL_TOP - 4 + random() * (FALL_BOTTOM - FALL_TOP - 4);
    const fall = 6 + random() * 5;
    const r = 1.7 + random() * 1.6;
    const fromY = FALL_TOP - 4 - y;
    const toY = FALL_BOTTOM - y;
    const style = {
      "--sky-fall": `${fall}s`,
      "--sky-start": `${-((y - FALL_TOP + 4) / (FALL_BOTTOM - FALL_TOP + 4)) * fall}s`,
      "--sky-y0": `${fromY}px`,
      "--sky-y1": `${toY}px`,
      "--sky-sway": `${2.2 + random() * 2}s`,
      "--sky-sway-by": `${1.5 + random() * 2.5}px`,
    } as CSSProperties;
    return (
      <g key={i} className="sky-flake" style={style}>
        <circle className="sky-flake-body" cx={x} cy={y} r={r} />
      </g>
    );
  });
  return <g className="sky-snow">{flakes}</g>;
}

// Lightning lights the clouds from behind, then the bolt shows in front.
function Flash({ id }: { id: string }) {
  return <ellipse className="sky-flash" cx={70} cy={30} rx={60} ry={34} fill={`url(#${id}-flash)`} />;
}

function Bolt() {
  return <path className="sky-bolt" d="M74 40L64 60H72L66 80L84 54H75L81 40Z" />;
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
