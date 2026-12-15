import NumberFlow, { NumberFlowGroup, type Format } from "@number-flow/react";
import { spring } from "motion";
import type { ReactNode } from "react";

// A number that rolls to its new value, each digit spinning on a spring, as
// NumberFlow draws it. It keeps the font of the element around it, so it drops
// in wherever a tile shows a figure. With reduced motion it simply changes.
const css = spring({ keyframes: [0, 1], bounce: 0.32, visualDuration: 0.7 }).toString();
const timing = { duration: Number.parseFloat(css), easing: css.slice(css.indexOf(" ") + 1) };

type Props = { value: number; format?: Format; prefix?: string; suffix?: string; className?: string };

export function Num({ value, format, prefix, suffix, className }: Props) {
  return (
    <NumberFlow
      className={className}
      value={value}
      format={format}
      prefix={prefix}
      suffix={suffix}
      locales={[]}
      transformTiming={timing}
      spinTiming={timing}
      opacityTiming={{ duration: 350, easing: "ease-out" }}
    />
  );
}

// Numbers that change together, such as hours and minutes, roll together.
export function NumGroup({ children }: { children: ReactNode }) {
  return <NumberFlowGroup>{children}</NumberFlowGroup>;
}
