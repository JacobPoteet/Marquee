import type { Level } from "../widgets/provider.ts";
import { area, busySize, isTicker, shapes, shrinkLast, shrinkSteps, span, type TileSize } from "../widgets/placement.ts";
import type { Widget } from "../widgets/schemas.ts";

// Space follows activity. Each widget has a home: where it sits when the
// whole wall is quiet, packed in listed order the way CSS `row dense` would.
// A busy widget grows to its busy size; to make room, quiet neighbours shrink,
// the last listed first (the cameras last of all), and tiles move as little as they can from home.
// Nothing is packed from scratch, so you never lose track of where a tile lives.
//
// A standby item has no home. While busy it takes the place of the idle tile
// the server named in `takes`, at that tile's size, so nothing else moves;
// with no tile to take, it comes in like a tile that grows, at its busy size,
// and quiet neighbours shrink to make room. A standby tile that finds no room
// stays off the wall.
//
// A standby item up for a turn is a guest. It sits in cells no other tile
// uses, or in an idle tile's place, and never moves or shrinks anything. The
// server picks the guests and their seats; a screen whose layout differs finds
// them the nearest thing to it. Both run this file.

export const COLS = 6;
export const ROWS = 4;

export type Place = { size: TileSize; col: number; row: number };
export type Layout = Record<string, Place>;
export type Item = {
  id: string;
  size: TileSize;
  busy: TileSize | null;
  level: Level;
  shrink: boolean;
  shapes?: readonly TileSize[];
  shrinkLast?: boolean;
  standby?: boolean;
  // For a standby item on the wall: the id of the tile whose place it takes.
  takes?: string;
  // A standby item up for a turn, and the cells the server gave it.
  turn?: boolean;
  seat?: Place;
};

// What the fitter needs to know of a widget's state.
export type Standing = { level?: Level; grow?: TileSize; takes?: string; turn?: unknown; seat?: Place };

// The busy size, or the size the provider asks for under `busy: auto`. A
// standby tile comes onto the wall at the size asked, smaller than its own or not.
function busyFor(widget: Widget, grow: TileSize | undefined): TileSize | null {
  if (!grow || widget.busy !== "auto") return busySize(widget);
  if (widget.show === "standby") return grow;
  return area(grow) > area(widget.size) ? grow : null;
}

// A page's widgets as the fitter takes them. Tickers and widgets switched off
// have no tile in the grid.
export function itemsOf(widgets: readonly Widget[], idOf: (index: number) => string, standing: (id: string) => Standing | undefined): Item[] {
  return widgets.flatMap((widget, i): Item[] => {
    if (isTicker(widget) || widget.show === "off") return [];
    const id = idOf(i);
    const { level = "quiet", grow, takes, turn, seat } = standing(id) ?? {};
    const own = shapes[widget.type];
    return [
      {
        id,
        size: widget.size,
        busy: busyFor(widget, grow),
        level,
        shrink: widget.shrink,
        ...(own && { shapes: own }),
        ...(shrinkLast.has(widget.type) && { shrinkLast: true }),
        ...(widget.show === "standby" && { standby: true, ...(takes && { takes }), ...(turn ? { turn: true, ...(seat && { seat }) } : {}) }),
      },
    ];
  });
}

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
export function homeLayout(all: readonly Item[]): Layout | null {
  const items = all.filter((item) => !item.standby);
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
export const cellsAsked = (items: readonly { size: TileSize; standby?: boolean }[]) =>
  items.reduce((sum, item) => (item.standby ? sum : sum + span[item.size].w * span[item.size].h), 0);

export function fit(all: readonly Item[], previous?: Layout): Layout | null {
  const home = homeLayout(all);
  if (!home) return null;

  const up = (item: Item) => item.level !== "quiet" || item.turn === true;

  // Each standby item on the wall that has a tile to take swaps into its place.
  const swaps = new Map<string, Item>();
  for (const item of all) {
    if (item.standby && up(item) && item.takes && home[item.takes] && !swaps.has(item.takes)) swaps.set(item.takes, item);
  }
  const start: Layout = {};
  // From here on a tile's quiet size is its size at home, which an overfull
  // page may have made smaller than the config asks. A standby item in a
  // taken place keeps that place's size: it neither grows nor shrinks.
  const items: Item[] = all.flatMap((item): Item[] => {
    if (item.standby) return [];
    const place = home[item.id]!;
    const swap = swaps.get(item.id);
    start[swap?.id ?? item.id] = place;
    return [swap ? { ...swap, size: place.size, busy: null, shrink: false } : { ...item, size: place.size }];
  });
  const swapped = new Set([...swaps.values()].map((item) => item.id));
  const arriving = all.filter((item) => item.standby && item.level !== "quiet" && !swapped.has(item.id));
  // Guests take what is left, so a busy tile keeps off their cells when it can.
  const guests = all.filter((item) => item.standby && item.turn && item.level === "quiet" && !swapped.has(item.id));
  const avoid = guests.reduce((mask, { id, seat }) => mask | maskOf(seat ?? previous?.[id]), 0);
  const arrives = new Set(arriving.map((item) => item.id));
  const pool = [...items, ...arriving];
  const listed = new Map(all.map((item, index) => [item.id, index]));

  // Alert before active, then listed order. When room runs out, the last of
  // these stays quiet first, and an arriving standby tile stays off the wall.
  const grown = pool
    .filter((item) => item.level !== "quiet" && (item.busy || arrives.has(item.id)))
    .sort((a, b) => rank(b.level) - rank(a.level) || listed.get(a.id)! - listed.get(b.id)!)
    .map((item) => item.id);

  for (let keep = grown.length; keep > 0; keep--) {
    const growing = new Set(grown.slice(0, keep));
    const present = pool.filter((item) => !arrives.has(item.id) || growing.has(item.id));
    // A standby tile is on the wall only while busy, so it arrives at its busy size.
    const options = present.map((item) => (growing.has(item.id) ? [item.busy ?? item.size] : [item.size]));
    const first = solve(present, options, start, previous, avoid);
    if (first) return seated(first, guests);

    const donors = donorOrder(present)
      .map((index) => ({ item: present[index]!, index }))
      .filter(({ item }) => !growing.has(item.id) && item.level === "quiet" && item.shrink);
    for (const { item, index } of donors) {
      for (const step of shrinkSteps(item.size, item.shapes)) {
        options[index] = step;
        const found = solve(present, options, start, previous, avoid);
        if (found) return seated(found, guests);
      }
    }
  }
  return seated(start, guests);
}

const maskOf = (place: Place | undefined) => (place ? (spots[place.size].find((s) => s.col === place.col && s.row === place.row)?.mask ?? 0) : 0);

// The layout with each guest in its seat, or, when that is taken or it has
// none, the first free spot for its size or a smaller one. A guest with
// nowhere to sit stays off the wall.
function seated(layout: Layout, guests: readonly Item[]): Layout {
  if (guests.length === 0) return layout;
  const out = { ...layout };
  let used = Object.values(layout).reduce((mask, place) => mask | maskOf(place), 0);
  const sit = (id: string, place: Place) => {
    out[id] = place;
    used |= maskOf(place);
  };
  for (const { id, seat } of guests) {
    const mask = maskOf(seat);
    if (seat && mask && (mask & used) === 0) sit(id, seat);
  }
  for (const guest of guests) {
    if (out[guest.id]) continue;
    for (const size of [guest.size, ...shrinkSteps(guest.size, guest.shapes).flat()]) {
      const spot = spots[size].find((s) => (s.mask & used) === 0);
      if (!spot) continue;
      sit(guest.id, { size, col: spot.col, row: spot.row });
      break;
    }
  }
  return out;
}

// A search stops after this many steps and keeps the best it found.
const BUDGET = 200_000;

// Places every item at one of its sizes, at the lowest cost: how far each tile
// moves from home, then how far from where it is now. An arriving standby
// tile has no home, so it costs nothing wherever it lands the first time.
function solve(items: readonly Item[], options: TileSize[][], home: Layout, previous: Layout | undefined, avoid = 0): Layout | null {
  const candidates = items.map((item, i) => {
    const from = home[item.id];
    const now = previous?.[item.id] ?? from;
    // A tile that grows stays anchored where it was; its neighbours move.
    const weight = from && cells(options[i]!) > cells([from.size]) ? 30 : 10;
    return options[i]!
      .flatMap((size) =>
        spots[size].map((spot) => ({
          size,
          spot,
          cost: (from ? weight * distance(spot, from) : 0) + (now ? distance(spot, now) : 0) + count(spot.mask & avoid),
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

// How many cells a mask covers.
function count(mask: number): number {
  let n = 0;
  for (let rest = mask; rest; rest &= rest - 1) n++;
  return n;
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
