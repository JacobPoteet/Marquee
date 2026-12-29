// The sun over the writing screen: red as it leaves the horizon, gold on the
// way up and nearly white at noon, then back again. It never moves for show,
// since someone is writing under it.

type Rgb = readonly [number, number, number];
// How high the sun is, and what it looks like there: the top and bottom of
// its face, and the light around it.
type Look = { height: number; top: Rgb; bottom: Rgb; glow: Rgb };

const LOOKS: readonly Look[] = [
  { height: 0, top: [255, 190, 122], bottom: [232, 98, 58], glow: [240, 128, 72] },
  { height: 0.3, top: [255, 218, 154], bottom: [247, 164, 82], glow: [248, 172, 98] },
  { height: 0.65, top: [255, 238, 200], bottom: [253, 208, 138], glow: [253, 210, 150] },
  { height: 1, top: [255, 250, 238], bottom: [255, 232, 190], glow: [255, 230, 186] },
];

// The arc in Writing.tsx: half an ellipse around (500, 400).
const RX = 420;
const RY = 340;

// Where equal lengths of the arc fall, since equal angles do not give them.
const STEPS = 400;
const LENGTHS = (() => {
  const all = [0];
  for (let i = 1; i <= STEPS; i++) {
    const [a, b] = [((i - 1) / STEPS) * Math.PI, (i / STEPS) * Math.PI];
    all.push(all[i - 1]! + Math.hypot(RX * (Math.cos(b) - Math.cos(a)), RY * (Math.sin(b) - Math.sin(a))));
  }
  return all;
})();

export type Sun = { x: number; height: number; top: string; bottom: string; glow: string };

export function sunAt(share: number): Sun {
  const length = Math.min(1, Math.max(0, share)) * LENGTHS[STEPS]!;
  const next = Math.max(1, LENGTHS.findIndex((each) => each >= length));
  const angle = ((next - 1 + (length - LENGTHS[next - 1]!) / (LENGTHS[next]! - LENGTHS[next - 1]!)) / STEPS) * Math.PI;
  const height = Math.max(0, Math.sin(angle));
  const above = Math.max(1, LOOKS.findIndex((look) => look.height >= height));
  const [low, high] = [LOOKS[above - 1]!, LOOKS[above]!];
  const part = (height - low.height) / (high.height - low.height);
  const mix = (key: "top" | "bottom" | "glow") => `rgb(${low[key].map((from, i) => Math.round(from + (high[key][i]! - from) * part)).join(" ")})`;
  return { x: 500 - RX * Math.cos(angle), height, top: mix("top"), bottom: mix("bottom"), glow: mix("glow") };
}

// Light that thins out the way haze does, and reaches nothing at the edge. Two
// or three stops would leave a ring where they meet.
export function falloff(peak: number, tight = 4): { offset: number; opacity: number }[] {
  const end = Math.exp(-tight);
  return Array.from({ length: 13 }, (_, i) => {
    const r = i / 12;
    return { offset: r, opacity: Number(((peak * (Math.exp(-tight * r * r) - end)) / (1 - end)).toFixed(4)) };
  });
}
