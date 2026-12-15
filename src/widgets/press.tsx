import { motion, type HTMLMotionProps } from "motion/react";
import { transition } from "../client/springs.ts";

// Press feedback for anything you click on the wall. Under the mouse it rises
// a touch; pressed, it squashes, wider and shorter, and springs back on
// release, overshooting a little as it does.
export const press = {
  whileHover: { scale: 1.03 },
  whileTap: { scaleX: 1.05, scaleY: 0.9 },
  transition: transition("pop"),
} as const;

// The same for a full-width row, where a big squash would read as a jolt.
export const pressRow = {
  whileHover: { scale: 1.008 },
  whileTap: { scaleX: 1.012, scaleY: 0.94 },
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
