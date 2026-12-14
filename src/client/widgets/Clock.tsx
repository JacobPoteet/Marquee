import type { WidgetOf } from "../../shared/schema.ts";
import { FlapText } from "../board/Flap.tsx";
import { useNow } from "../board/useNow.ts";

export function Clock({ widget }: { widget: WidgetOf<"clock"> }) {
  const now = useNow(1000);
  const zone = widget.timezone ? { timeZone: widget.timezone } : {};
  const parts = new Intl.DateTimeFormat([], {
    ...zone,
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: widget.format === "12h",
  }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";

  const hour = widget.format === "12h" ? part("hour").padStart(2, " ") : part("hour").padStart(2, "0");
  const time = `${hour}:${part("minute")}${widget.seconds ? `:${part("second")}` : ""}`;
  const period = part("dayPeriod");
  const date = now.toLocaleDateString([], { ...zone, weekday: "long", month: "long", day: "numeric" });

  return (
    <div className="clock">
      <FlapText text={time} className="clock-time" />
      {period && <FlapText text={period} cells={2} className="clock-period" offset={time.length} />}
      <p className="clock-date">{date}</p>
    </div>
  );
}
