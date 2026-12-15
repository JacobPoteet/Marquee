import { useEffect, useState } from "react";
import type { ViewProps } from "../views.ts";
import type { WeatherData } from "../weather/location.ts";
import { ClockWeather } from "../weather/View.tsx";

export function Clock({ widget, state }: ViewProps<"clock">) {
  const now = useNow(widget.seconds ? 1000 : 10_000);
  const zone = widget.timezone ? { timeZone: widget.timezone } : {};
  const parts = new Intl.DateTimeFormat([], {
    ...zone,
    hour: "numeric",
    minute: "2-digit",
    second: widget.seconds ? "2-digit" : undefined,
    hour12: widget.format === "12h",
  }).formatToParts(now);
  // The digits set large; "pm" sits beside them in small italic.
  const time = parts
    .filter((part) => part.type !== "dayPeriod")
    .map((part) => part.value)
    .join("")
    .trim();
  const period = parts.find((part) => part.type === "dayPeriod")?.value.toLowerCase();
  const weather = state?.data as WeatherData | undefined;
  const date = now.toLocaleDateString([], { ...zone, weekday: "long", month: "long", day: "numeric" });
  return (
    <div className="clock">
      <div className="clock-top">
        <time className="clock-time" dateTime={now.toISOString()}>
          <span>{time}</span>
          {period && <span className="clock-period">{period}</span>}
        </time>
        <span className="clock-date">{date}</span>
      </div>
      {weather && <ClockWeather data={weather} />}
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
