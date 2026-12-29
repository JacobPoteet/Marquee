import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

// How fast cut-off text slides, in px per second, and the shortest loop. A
// loop rests at the start, slides to the end over 60% of it, rests there,
// then fades out and back in at the start; see .scroll-text in styles/controls.css.
const SPEED = 12;
const SLIDE_SHARE = 0.6;
const MIN_LOOP_S = 18;

// One line of text in an element that clips it. When the text fits it sits
// still. When it doesn't, it slides along to show its end and fades back, like a
// long track title on an iPod. `className` is the element's own class, which
// keeps its font and its overflow: hidden.
export function ScrollText({ className, title, children }: { className: string; title?: string; children: ReactNode }) {
  const box = useRef<HTMLSpanElement>(null);
  const text = useRef<HTMLSpanElement>(null);
  const [over, setOver] = useState(0);
  // Each line starts its loop at its own point, so lines don't slide in step.
  const [phase] = useState(() => Math.random());

  useLayoutEffect(() => {
    const outer = box.current;
    const inner = text.current;
    if (!outer || !inner) return;
    const measure = () => setOver(Math.max(0, Math.ceil(inner.offsetWidth - outer.clientWidth)));
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(outer);
    watch.observe(inner);
    return () => watch.disconnect();
  }, [children]);

  // A pixel or two over is rounding, not a cut-off word.
  const moving = over > 2;
  const loop = Math.max(MIN_LOOP_S, over / SPEED / SLIDE_SHARE);
  const style = moving ? ({ "--scroll-by": `${-over}px`, "--scroll-loop": `${loop}s`, "--scroll-start": `${-phase * loop}s` } as CSSProperties) : undefined;
  return (
    <span ref={box} className={`${className} scroll-text${moving ? " is-scrolling" : ""}`} title={title} style={style}>
      <span ref={text} className="scroll-text-inner">
        {children}
      </span>
    </span>
  );
}
