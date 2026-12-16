import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { widgetId, type Widget, type WidgetStates } from "../shared/schema.ts";
import { area, busySize, isTicker, shapes, shrinkLast, type TileSize } from "../widgets/placement.ts";
import { cellsAsked, COLS, fit, grewIn, homeLayout, ROWS, sameLayout, type Item, type Layout } from "./layout.ts";

// At most one rearrangement this often; the rest wait in line. An alert
// jumps the line. The server's director already spaces its changes by the
// config's `director.gap`; this keeps a screen from rushing them, say after
// it reconnects with several at once.
export const REARRANGE_MS = 20_000;
// A tile that grew keeps its ring this long, or until the mouse moves.
export const RING_MS = 10 * 60_000;

// Phones stack the tiles in two columns, so there is no grid to fit: a busy
// tile only switches to its busy view, in its place in the list.
const PHONE = "(max-aspect-ratio: 1/1), (max-width: 700px)";

// The busy size, or the size the provider asks for under `busy: auto`.
function busyFor(widget: Widget, grow: TileSize | undefined): TileSize | null {
  if (!grow || widget.busy !== "auto") return busySize(widget);
  return area(grow) > area(widget.size) ? grow : null;
}

export type Placement = { size: TileSize; col?: number; row?: number; ring: boolean };

// `overfull` is set when the page asks for more cells than the grid has even
// with every quiet tile at its smallest; the tiles then flow as CSS packs them.
// `places` lines up with the page's widgets; a ticker has no place.
export type WallLayout = { places: Array<Placement | undefined>; overfull: { asked: number; cells: number } | null };

export function useLayout(widgets: readonly Widget[], states: WidgetStates, page: number, gapMs = REARRANGE_MS): WallLayout {
  const phone = useMedia(PHONE);
  // Data arrives every few seconds, but the layout changes only with a level,
  // so the fitter runs only when one does.
  const levels = widgets.map((_, i) => states[widgetId(page, i)]?.level ?? "quiet").join(",");
  // A tile in the spotlight grew to show off, not because something happened,
  // so it gets no ring.
  const shown = widgets.map((_, i) => (states[widgetId(page, i)]?.spotlight ? widgetId(page, i) : "")).join(",");
  const grows = widgets.map((_, i) => states[widgetId(page, i)]?.grow ?? "").join(",");
  const items = useMemo(() => {
    const each = levels.split(",") as Item["level"][];
    const wants = grows.split(",") as Array<TileSize | "">;
    return widgets.flatMap((widget, i): Item[] =>
      isTicker(widget)
        ? []
        : [
            {
              id: widgetId(page, i),
              size: widget.size,
              busy: busyFor(widget, wants[i] || undefined),
              level: each[i] ?? "quiet",
              shrink: widget.shrink,
              ...(shapes[widget.type] && { shapes: shapes[widget.type] }),
              ...(shrinkLast.has(widget.type) && { shrinkLast: true }),
            },
          ],
    );
  }, [widgets, page, levels, grows]);
  // The wall's shape without levels: when it changes, the config did, and
  // the new layout applies at once.
  // A provider's `grow` changes with the data, so the shape reads the
  // configured busy size, and a grown tile still rings and waits its turn.
  const shape = widgets.map((w, i) => `${widgetId(page, i)}:${w.size}:${isTicker(w) ? "ticker" : busySize(w)}:${w.shrink}`).join(" ");

  const [applied, setApplied] = useState<{ shape: string; layout: Layout | null } | null>(null);
  const [rings, setRings] = useState<ReadonlySet<string>>(new Set());
  const last = useRef(0);

  useEffect(() => {
    if (phone) return;
    const current = applied?.shape === shape ? applied.layout : null;
    const target = fit(items, current ?? undefined);
    if (applied?.shape === shape && sameLayout(current, target)) return;

    // Only a tile that grew past its configured size rings; one that only
    // won back room it gave up does not.
    const busy = (id: string) => {
      const item = items.find((i) => i.id === id);
      const place = target?.[id];
      return item !== undefined && place !== undefined && area(place.size) > area(item.size);
    };
    const spotlit = new Set(shown.split(","));
    const grew = current && target ? grewIn(current, target).filter(busy).filter((id) => !spotlit.has(id)) : [];

    const apply = () => {
      last.current = Date.now();
      const commit = () => setApplied({ shape, layout: target });
      if (current && target && document.startViewTransition) {
        document.startViewTransition(() => flushSync(commit));
      } else {
        commit();
      }
      setRings((old) => {
        const kept = [...old].filter(busy);
        return kept.length === old.size && grew.length === 0 ? old : new Set([...kept, ...grew]);
      });
    };

    const alert = grew.some((id) => items.find((i) => i.id === id)?.level === "alert");
    const wait = last.current + gapMs - Date.now();
    if (applied?.shape !== shape || alert || wait <= 0) {
      apply();
      return;
    }
    const timer = setTimeout(apply, wait);
    return () => clearTimeout(timer);
  }, [items, shape, applied, phone, shown, gapMs]);

  // The ring stays until you move the mouse, or RING_MS passes.
  useEffect(() => {
    if (rings.size === 0) return;
    const clear = () => setRings(new Set());
    const timer = setTimeout(clear, RING_MS);
    // A move in the first moments is the hand that was already on the mouse.
    const start = setTimeout(() => window.addEventListener("pointermove", clear, { once: true }), 6_000);
    return () => {
      clearTimeout(timer);
      clearTimeout(start);
      window.removeEventListener("pointermove", clear);
    };
  }, [rings]);

  // Back from the fitter's items to one entry per widget.
  const byId = (place: (item: Item) => Placement) => {
    const found = new Map(items.map((item) => [item.id, place(item)]));
    return widgets.map((_, i) => found.get(widgetId(page, i)));
  };
  if (phone) {
    return { places: byId((item) => ({ size: item.busy && item.level !== "quiet" ? item.busy : item.size, ring: false })), overfull: null };
  }
  const layout = applied?.shape === shape ? applied.layout : homeLayout(items);
  const places = byId((item) => {
    const place = layout?.[item.id];
    return place ? { size: place.size, col: place.col, row: place.row, ring: rings.has(item.id) } : { size: item.size, ring: false };
  });
  return { places, overfull: layout || items.length === 0 ? null : { asked: cellsAsked(items), cells: COLS * ROWS } };
}

function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const change = () => setMatches(list.matches);
    list.addEventListener("change", change);
    return () => list.removeEventListener("change", change);
  }, [query]);
  return matches;
}
