import { useEffect, useLayoutEffect, useRef } from "react";

// Shrinks a tile's contents a little when they would only just overflow it, so a
// row cut off by a few pixels fits instead of scrolling. It sets `--fit` on the
// element, from 1 down to `min`, and the CSS zooms the children by it. Past
// `min` the element scrolls as before: a long list should still scroll.
export function useFit<T extends HTMLElement>(min = 0.75) {
  const ref = useRef<T>(null);
  // Contents change with each render; the tile's size changes on its own.
  useLayoutEffect(() => fit(ref.current, min));
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(() => fit(el, min));
    observer.observe(el);
    return () => observer.disconnect();
  }, [min]);
  return ref;
}

function fit(el: HTMLElement | null, min: number): void {
  if (!el) return;
  el.style.setProperty("--fit", "1");
  let scale = 1;
  // Smaller children can reflow into fewer rows, so it measures again.
  for (let i = 0; i < 4 && el.scrollHeight > el.clientHeight + 1 && scale > min; i++) {
    scale = Math.max(min, (scale * el.clientHeight) / el.scrollHeight - 0.01);
    el.style.setProperty("--fit", scale.toFixed(3));
  }
}
