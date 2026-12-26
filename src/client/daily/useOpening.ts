import { useEffect, useState } from "react";
import type { DailyConfig } from "../../shared/daily.ts";

// How Marquee opens, one act after another.
//   dark:    nothing yet; the config and the first picture are on their way
//   night:   the wallpaper's night frame, and the time in the middle
//   dawn:    the wallpaper turns to the present
//   settled: the daily page or the wall arrives
//   over:    everything is in place
// Only the day's first page goes through night and dawn. Every other open
// fades up from dark straight to settled.
export type Act = "dark" | "night" | "dawn" | "settled" | "over";

const LAST_MS: Record<Exclude<Act, "dark" | "over">, number> = { night: 1900, dawn: 3700, settled: 2800 };
const NEXT: Record<Exclude<Act, "dark" | "over">, Act> = { night: "dawn", dawn: "settled", settled: "over" };
// Dark for at least a moment, so a window still finding its place on the
// monitor is not half way through the opening, and never waiting long for a
// picture that will not come.
const DARK_MS = 450;
const PATIENCE_MS = 3000;

// Someone who asks their system for less motion gets the short opening.
export function openingOf(mode: DailyConfig["opening"]): DailyConfig["opening"] {
  return mode === "full" && matchMedia("(prefers-reduced-motion: reduce)").matches ? "short" : mode;
}

export function useOpening({ decided, first, mode, picture }: { decided: boolean; first: boolean; mode: DailyConfig["opening"]; picture: boolean }): Act {
  const [act, setAct] = useState<Act>("dark");
  const [began] = useState(() => performance.now());

  useEffect(() => {
    if (act !== "dark" || !decided || mode === "off") return;
    const next = first && mode === "full" ? "night" : "settled";
    const id = setTimeout(() => setAct(next), picture ? Math.max(0, began + DARK_MS - performance.now()) : PATIENCE_MS);
    return () => clearTimeout(id);
  }, [act, began, decided, first, mode, picture]);

  useEffect(() => {
    if (act === "dark" || act === "over") return;
    const id = setTimeout(() => setAct(NEXT[act]), LAST_MS[act]);
    return () => clearTimeout(id);
  }, [act]);

  // Any key or press goes straight to the page.
  const long = act === "night" || act === "dawn";
  useEffect(() => {
    if (!long) return;
    const skip = (event: Event) => {
      // The space bar would scroll the page it opens.
      if (event instanceof KeyboardEvent && event.key === " ") event.preventDefault();
      setAct("settled");
    };
    window.addEventListener("keydown", skip);
    window.addEventListener("pointerdown", skip);
    return () => {
      window.removeEventListener("keydown", skip);
      window.removeEventListener("pointerdown", skip);
    };
  }, [long]);

  return act === "dark" && decided && mode === "off" ? "over" : act;
}
