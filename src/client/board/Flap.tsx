import { useEffect, useRef, useState } from "react";
import { drumPath, toFlapChar } from "./drum.ts";
import { useReducedMotion } from "./useNow.ts";

// Time each character stays up while the drum turns.
const STEP_MS = 85;
// Delay between neighbouring flaps, so a change ripples left to right.
const RIPPLE_MS = 28;

type FlapState = { current: string; previous: string; turn: number };

// One split-flap cell. A new `char` turns the drum forward through every
// character in between, the way a station board does. It mounts blank, so a
// fresh board spins up into its text.
export function Flap({ char, index = 0 }: { char: string; index?: number }) {
  const reduced = useReducedMotion();
  const target = toFlapChar(char);
  const [state, setState] = useState<FlapState>(() => ({
    current: reduced ? target : " ",
    previous: reduced ? target : " ",
    turn: 0,
  }));
  const shown = useRef(state.current);

  useEffect(() => {
    // With reduced motion the render shows the target directly; keep the ref in
    // step so turning motion back on starts from what the screen shows.
    if (reduced) {
      shown.current = target;
      return;
    }
    const path = drumPath(shown.current, target);
    const timers = path.map((next, step) =>
      setTimeout(
        () => {
          setState((prior) => ({ current: next, previous: prior.current, turn: prior.turn + 1 }));
          shown.current = next;
        },
        index * RIPPLE_MS + step * STEP_MS,
      ),
    );
    return () => timers.forEach(clearTimeout);
  }, [target, index, reduced]);

  const { current, previous, turn } = reduced ? { current: target, previous: target, turn: 0 } : state;
  return (
    <span className={target === ":" ? "flap flap-narrow" : "flap"} aria-hidden="true">
      <span className="flap-half flap-top">
        <span>{current}</span>
      </span>
      <span className="flap-half flap-bottom">
        <span>{previous}</span>
      </span>
      {turn > 0 && (
        <>
          <span key={`t${turn}`} className="flap-half flap-top flap-leaf-fall">
            <span>{previous}</span>
          </span>
          <span key={`b${turn}`} className="flap-half flap-bottom flap-leaf-land">
            <span>{current}</span>
          </span>
        </>
      )}
    </span>
  );
}

// A row of flaps. `cells` pads short text with blanks so the row keeps its
// width when the value shrinks; longer text is cut to fit.
export function FlapText({
  text,
  cells,
  className = "",
  offset = 0,
}: {
  text: string;
  cells?: number;
  className?: string;
  offset?: number;
}) {
  const width = cells ?? text.length;
  const chars = text.slice(0, width).padEnd(width, " ").split("");
  return (
    <span className={`flap-row ${className}`}>
      <span className="sr-only">{text}</span>
      {chars.map((char, i) => (
        <Flap key={i} char={char} index={offset + i} />
      ))}
    </span>
  );
}
