import { spring } from "motion";

// The wall's springs, in one place. CSS gets them as `--spring-*` custom
// properties (a duration and a linear() easing Motion works out from the
// physics), and React components pass the same settings to Motion.
export const springs = {
  // A tile sliding to a new cell or growing: overshoots a little and settles.
  move: { bounce: 0.28, visualDuration: 0.65 },
  // Something arriving or answering a press: a livelier bounce.
  pop: { bounce: 0.5, visualDuration: 0.45 },
  // Bars and progress filling: quick, barely past the mark.
  fill: { bounce: 0.18, visualDuration: 0.7 },
} as const;

export type SpringName = keyof typeof springs;

// For Motion's `transition` prop.
export const transition = (name: SpringName) => ({ type: "spring" as const, ...springs[name] });

// Sets --spring-<name>-duration and --spring-<name>-easing on the root.
export function installSprings(root: HTMLElement = document.documentElement): void {
  for (const [name, options] of Object.entries(springs)) {
    const css = spring({ keyframes: [0, 1], ...options }).toString();
    const at = css.indexOf(" ");
    root.style.setProperty(`--spring-${name}-duration`, css.slice(0, at));
    root.style.setProperty(`--spring-${name}-easing`, css.slice(at + 1));
  }
}
