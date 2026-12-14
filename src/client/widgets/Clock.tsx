import { useEffect, useState } from "react";
import NumberFlow, { NumberFlowGroup } from "@number-flow/react";
import type { WidgetOf } from "../../shared/schema.ts";

export function Clock({ widget }: { widget: WidgetOf<"clock"> }) {
  const now = useNow(1000);
  const zone = widget.timezone ? { timeZone: widget.timezone } : {};
  const parts = new Intl.DateTimeFormat("en-US", {
    ...zone,
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hourCycle: widget.format === "12h" ? "h12" : "h23",
  }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const date = now.toLocaleDateString([], { ...zone, weekday: "long", month: "long", day: "numeric" });
  const twoDigits = { minimumIntegerDigits: 2 };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline gap-3 font-light tracking-tighter tabular-nums">
        <NumberFlowGroup>
          <span className="flex items-baseline text-7xl leading-none [--number-flow-mask-height:0.1em] md:text-8xl lg:text-9xl">
            <NumberFlow value={Number(part("hour"))} format={widget.format === "24h" ? twoDigits : {}} trend={1} />
            <span className="-mx-0.5 text-muted-foreground">:</span>
            <NumberFlow value={Number(part("minute"))} format={twoDigits} trend={1} digits={{ 1: { max: 5 } }} />
            {widget.seconds && (
              <>
                <span className="-mx-0.5 text-muted-foreground">:</span>
                <NumberFlow value={Number(part("second"))} format={twoDigits} trend={1} digits={{ 1: { max: 5 } }} />
              </>
            )}
          </span>
        </NumberFlowGroup>
        {widget.format === "12h" && (
          <span className="text-2xl font-normal tracking-normal text-muted-foreground md:text-3xl">{part("dayPeriod")}</span>
        )}
      </div>
      <p className="text-lg text-muted-foreground md:text-xl">{date}</p>
    </div>
  );
}

function useNow(intervalMs: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
