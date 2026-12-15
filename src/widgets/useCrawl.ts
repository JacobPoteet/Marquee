import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";

// How fast a crawl moves, in px per second: slow enough to read a headline
// from across the room.
export const CRAWL_PX_PER_S = 40;

// The style for a crawl's track, which holds its run twice and slides left by
// half its width each loop (the stk-crawl keyframes). The loop takes as long
// as that half needs at CRAWL_PX_PER_S, so every crawl on the wall moves at
// the same speed whatever its headlines' length or the room it has.
export function useCrawl<T extends HTMLElement>(): { ref: RefObject<T | null>; style: CSSProperties | undefined } {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const track = ref.current;
    if (!track) return;
    const measure = () => setWidth(track.scrollWidth / 2);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(track);
    return () => watch.disconnect();
  }, []);
  // Until it is measured, the track waits rather than run at a guessed speed.
  return { ref, style: width > 0 ? { animationDuration: `${width / CRAWL_PX_PER_S}s` } : { animationPlayState: "paused" } };
}
