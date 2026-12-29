import { AnimatePresence, motion, usePresence } from "motion/react";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { grain, grainSize } from "./grain.ts";

// How the daily page moves: slowly, one thing into the next. The timings that
// CSS needs are in daily.css.

export const CALM = [0.22, 0.7, 0.2, 1] as const;

export const lessMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

// As long as the slowest part takes to leave (daily.css).
const LEAVE_MS = 1150;

// One full-screen layer inside AnimatePresence. Its parts come and go by
// themselves, since fading the layer as a whole would switch off the blur
// behind them for as long as the fade lasts.
export function Layer({ children }: { children: ReactNode }) {
  const [present, remove] = usePresence();
  useEffect(() => {
    if (present) return;
    const id = setTimeout(remove, LEAVE_MS);
    return () => clearTimeout(id);
  }, [present, remove]);
  return (
    <div className={`dp${present ? "" : " is-leaving"}`} inert={!present} style={{ "--grain": grain(), "--grain-size": grainSize() } as CSSProperties}>
      {children}
    </div>
  );
}

// Words that change in place: the old ones fade before the new ones come.
export function Soft({ children }: { children: string }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.span key={children} className="dp-soft" initial={{ opacity: 0, filter: "blur(4px)" }} animate={{ opacity: 1, filter: "blur(0px)" }} exit={{ opacity: 0, filter: "blur(4px)" }} transition={{ duration: 0.7, ease: "easeInOut" }}>
        {children}
      </motion.span>
    </AnimatePresence>
  );
}

const STILL_MS = 6000;

// Whether to leave someone alone with the page: from the first key they type,
// or once the pointer has rested a while. Moving it, Tab or Escape brings the
// controls back, and so does the end of the time. With that `done` they stay
// until someone types again, since what comes next is a choice.
export function useQuiet(done: boolean): boolean {
  const [quiet, setQuiet] = useState(false);
  useEffect(() => {
    let id: ReturnType<typeof setTimeout> | undefined;
    let at: { x: number; y: number } | null = null;
    const wake = () => {
      setQuiet(false);
      clearTimeout(id);
      if (done) return;
      // A control someone has reached with the keyboard stays in sight.
      id = setTimeout(() => setQuiet(!document.querySelector(".dp-writing button:focus-visible")), STILL_MS);
    };
    const onMove = (event: PointerEvent) => {
      // A desk that shakes is not a hand on the mouse.
      if (at && event.type === "pointermove" && Math.hypot(event.clientX - at.x, event.clientY - at.y) < 6) return;
      at = { x: event.clientX, y: event.clientY };
      wake();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Tab" || event.key === "Escape") return wake();
      if (!(event.target instanceof HTMLTextAreaElement) || event.ctrlKey || event.metaKey || event.altKey) return;
      clearTimeout(id);
      setQuiet(true);
    };
    wake();
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onMove, { passive: true });
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(id);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onMove);
      window.removeEventListener("keydown", onKey);
    };
  }, [done]);
  return quiet;
}
