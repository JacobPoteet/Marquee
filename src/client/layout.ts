import type { Level } from "../widgets/provider.ts";
import { shrinkSteps, span, type TileSize } from "../widgets/placement.ts";

// Space follows activity. Each widget has a home: where it sits when the
// whole wall is quiet, packed in listed order the way CSS `row dense` would.
// A busy widget grows to its busy size; to make room, quiet neighbours shrink,
// the last listed first (the cameras last of all), and tiles move as little as they can from home.
// Nothing is packed from scratch, so you never lose track of where a tile lives.

export const COLS = 6;
export const ROWS = 4;

export type Place = { size: TileSize; col: number; row: number };
export type Layout = Record<string, Place>;
export type Item = { id: string; size: TileSize; busy: TileSize | null; level: Level; shrink: boolean; shapes?: readonly TileSize[]; shrinkLast?: boolean };

type Spot = { col: number; row: number; mask: number };

// Every position of each size, as a bitmask of the cells it covers.
const spots: Record<TileSize, Spot[]> = { small: [], wide: [], tall: [], large: [] };
for (const size of Object.keys(spots) as TileSize[]) {
  const { w, h } = span[size];
  for (let row = 0; row + h <= ROWS; row++) {
    for (let col = 0; col + w <= COLS; col++) {
      let mask = 0;
      for (let r = row; r < row + h; r++) for (let c = col; c < col + w; c++) mask |= 1 << (r * COLS + c);
      spots[size].push({ col, row, mask });
    }
  }
}

// Each item at the first spot, in reading order, where it fits. Null when the
// wall is full: the screen then lets CSS flow the tiles as before.
export function pack(items: readonly { id: string; size: TileSize }[]): Layout | null {
  let used = 0;
  const layout: Layout = {};
  for (const item of items) {
    const spot = spots[item.size].find((s) => (s.mask & used) === 0);
    if (!spot) return null;
    used |= spot.mask;
    layout[item.id] = { size: item.size, col: spot.col, row: spot.row };
  }
  return layout;
}

const rank = (level: Level) => (level === "alert" ? 2 : level === "active" ? 1 : 0);

// The arrangement for the wall's current levels. `previous` is what the
// screen shows now, and breaks ties so a tile that already moved stays put.
// Where each tile lives on a quiet wall: packed in listed order, or, when
// the tiles don't pack that way, the closest arrangement to it. A page that
// asks for more room than the grid has shrinks its quiet tiles, the last
// listed first, until it fits. Null when even that fails.
export function homeLayout(items: readonly Item[]): Layout | null {
  const packed = pack(items);
  if (packed) return packed;
  const corner: Layout = Object.fromEntries(items.map((item) => [item.id, { size: item.size, col: 0, row: 0 }]));
  const options = items.map((item) => [item.size]);
  const arranged = solve(items, options, corner, undefined);
  if (arranged) return arranged;
  const sizes = items.map((item) => item.size);
  for (const index of donorOrder(items)) {
    if (!items[index]!.shrink) continue;
    for (const step of shrinkSteps(items[index]!.size, items[index]!.shapes)) {
      for (const size of step) {
        sizes[index] = size;
        const smaller = items.map((item, i) => ({ ...item, size: sizes[i]! }));
        const found = pack(smaller) ?? solve(smaller, smaller.map((item) => [item.size]), corner, undefined);
        if (found) return found;
      }
    }
  }
  return null;
}

// The order tiles give up room in: the last listed first, except that a
// `shrinkLast` tile, such as the cameras, goes after all the others.
function donorOrder(items: readonly Item[]): number[] {
  const indexes = items.map((_, i) => i).reverse();
  return [...indexes.filter((i) => !items[i]!.shrinkLast), ...indexes.filter((i) => items[i]!.shrinkLast)];
}

// Cells the tiles ask for at their configured sizes. The grid has COLS * ROWS.
export const cellsAsked = (items: readonly { size: TileSize }[]) => items.reduce((sum, item) => sum + span[item.size].w * span[item.size].h, 0);

export function fit(all: readonly Item[], previous?: Layout): Layout | null {
  const home = homeLayout(all);
  if (!home) return null;
  // From here on a tile's quiet size is its size at home, which an overfull
  // page may have made smaller than the config asks.
  const items = all.map((item) => ({ ...item, size: home[item.id]!.size }));

  // Alert before active, then listed order. When room runs out, the last of
  // these stays quiet first.
  const grown = items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.busy && item.level !== "quiet")
    .sort((a, b) => rank(b.item.level) - rank(a.item.level) || a.index - b.index)
    .map(({ item }) => item.id);

  for (let keep = grown.length; keep > 0; keep--) {
    const growing = new Set(grown.slice(0, keep));
    const options = items.map((item) => (growing.has(item.id) ? [item.busy!] : [item.size]));
    const first = solve(items, options, home, previous);
    if (first) return first;

    const donors = donorOrder(items)
      .map((index) => ({ item: items[index]!, index }))
      .filter(({ item }) => !growing.has(item.id) && item.level === "quiet" && item.shrink);
    for (const { item, index } of donors) {
      for (const step of shrinkSteps(item.size, item.shapes)) {
        options[index] = step;
        const found = solve(items, options, home, previous);
        if (found) return found;
      }
    }
  }
  return home;
}

// A search stops after this many steps and keeps the best it found.
const BUDGET = 200_000;

// Places every item at one of its sizes, at the lowest cost: how far each tile
// moves from home, then how far from where it is now.
function solve(items: readonly Item[], options: TileSize[][], home: Layout, previous: Layout | undefined): Layout | null {
  const candidates = items.map((item, i) => {
    const from = home[item.id]!;
    const now = previous?.[item.id] ?? from;
    // A tile that grows stays anchored where it was; its neighbours move.
    const weight = cells(options[i]!) > cells([from.size]) ? 30 : 10;
    return options[i]!
      .flatMap((size) =>
        spots[size].map((spot) => ({
          size,
          spot,
          cost: weight * distance(spot, from) + distance(spot, now),
        })),
      )
      .sort((a, b) => a.cost - b.cost || a.spot.row - b.spot.row || a.spot.col - b.spot.col);
  });
  // Big tiles first: they have the fewest places to go.
  const order = items.map((_, i) => i).sort((a, b) => cells(options[b]!) - cells(options[a]!) || a - b);

  let best: { cost: number; picks: number[] } | null = null;
  const picks = new Array<number>(items.length).fill(-1);
  let steps = 0;

  const visit = (depth: number, used: number, cost: number): void => {
    if (steps++ > BUDGET || (best && cost >= best.cost)) return;
    if (depth === order.length) {
      best = { cost, picks: [...picks] };
      return;
    }
    const i = order[depth]!;
    const list = candidates[i]!;
    for (let c = 0; c < list.length; c++) {
      const candidate = list[c]!;
      if ((candidate.spot.mask & used) !== 0) continue;
      if (best && cost + candidate.cost >= best.cost) break;
      picks[i] = c;
      visit(depth + 1, used | candidate.spot.mask, cost + candidate.cost);
    }
    picks[i] = -1;
  };
  visit(0, 0, 0);

  const found = best as { cost: number; picks: number[] } | null;
  if (!found) return null;
  const layout: Layout = {};
  items.forEach((item, i) => {
    const { size, spot } = candidates[i]![found.picks[i]!]!;
    layout[item.id] = { size, col: spot.col, row: spot.row };
  });
  return layout;
}

const distance = (a: { col: number; row: number }, b: { col: number; row: number }) => Math.abs(a.col - b.col) + Math.abs(a.row - b.row);

const cells = (sizes: TileSize[]) => Math.max(...sizes.map((s) => span[s].w * span[s].h));

export function sameLayout(a: Layout | null, b: Layout | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((k) => {
    const p = a[k]!;
    const q = b[k];
    return q !== undefined && p.size === q.size && p.col === q.col && p.row === q.row;
  });
}

// Tiles that take more room in `next` than in `last`: the ones that grew.
export function grewIn(last: Layout | null, next: Layout): string[] {
  return Object.keys(next).filter((id) => {
    const before = last?.[id];
    const after = next[id]!;
    return before !== undefined && span[after.size].w * span[after.size].h > span[before.size].w * span[before.size].h;
  });
}
