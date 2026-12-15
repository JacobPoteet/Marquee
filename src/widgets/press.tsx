import { motion, type HTMLMotionProps } from "motion/react";
import { transition } from "../client/springs.ts";

// Press feedback for anything you click on the wall. Pressed, it sinks a
// little and springs back on release, overshooting a touch. Nothing grows:
// a tile clips what spills past its edge, so a growing link was cut off.
// Under the mouse, each item's own CSS lightens its background or its text.
export const press = {
  whileTap: { scale: 0.95 },
  transition: transition("pop"),
} as const;

// The same for a full-width row, where a big sink would read as a jolt.
export const pressRow = {
  whileTap: { scale: 0.985 },
  transition: transition("pop"),
} as const;

// Something new arriving: it drops in stretched tall, lands, and settles.
export const arrive = {
  initial: { opacity: 0, y: -14, scaleX: 0.92, scaleY: 1.12 },
  animate: { opacity: 1, y: 0, scaleX: 1, scaleY: 1 },
  exit: { opacity: 0, scale: 0.9 },
  transition: transition("pop"),
} as const;

// A bar that fills to a share (0 to 1) on a spring rather than jumping.
// `axis` x fills a progress bar from the left; y grows a chart bar upward.
export function Fill({ share, axis = "x", delay = 0, ...rest }: { share: number; axis?: "x" | "y"; delay?: number } & HTMLMotionProps<"span">) {
  const size = `${Math.max(0, Math.min(1, share)) * 100}%`;
  const target = axis === "x" ? { width: size } : { height: size };
  return <motion.span initial={axis === "x" ? { width: 0 } : { height: 0 }} animate={target} transition={{ ...transition("fill"), delay }} {...rest} />;
}
