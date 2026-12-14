import { useEffect, useState } from "react";
import type { WidgetOf } from "../../shared/schema.ts";

export function Clock({ widget }: { widget: WidgetOf<"clock"> }) {
  const now = useNow(widget.seconds ? 1000 : 10_000);
  const zone = widget.timezone ? { timeZone: widget.timezone } : {};
  const time = now.toLocaleTimeString([], {
    ...zone,
    hour: "numeric",
    minute: "2-digit",
    second: widget.seconds ? "2-digit" : undefined,
    hour12: widget.format === "12h",
  });
  const date = now.toLocaleDateString([], { ...zone, weekday: "long", month: "long", day: "numeric" });
  return (
    <div className="clock">
      <time className="clock-time" dateTime={now.toISOString()}>
        {time}
      </time>
      <span className="clock-date">{date}</span>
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
