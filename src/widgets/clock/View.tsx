import { useEffect, useState } from "react";
import type { ViewProps } from "../views.ts";
import type { WeatherData } from "../weather/location.ts";
import { ClockForecast, ClockWeather } from "../weather/View.tsx";
import { Num, NumGroup } from "../Num.tsx";
import { calendarLine } from "../calendar/View.tsx";

export function Clock({ widget, state, widgets, states, page }: ViewProps<"clock">) {
  const now = useNow(widget.seconds ? 1000 : 10_000);
  const zone = widget.timezone ? { timeZone: widget.timezone } : {};
  const parts = new Intl.DateTimeFormat([], {
    ...zone,
    hour: "numeric",
    minute: "2-digit",
    second: widget.seconds ? "2-digit" : undefined,
    hour12: widget.format === "12h",
  }).formatToParts(now);
  // The digits set large and roll as they change; "pm" sits beside them in
  // small italic.
  const digits = parts.filter((part) => part.type === "hour" || part.type === "minute" || part.type === "second");
  const separator = parts.find((part) => part.type === "literal" && part.value.trim())?.value.trim() ?? ":";
  const period = parts.find((part) => part.type === "dayPeriod")?.value.toLowerCase();
  const weather = state?.data as WeatherData | undefined;
  const date = now.toLocaleDateString([], { ...zone, weekday: "long", month: "long", day: "numeric" });
  // While the director shows the clock off, a large clock sets the time
  // smaller and gives the room to the forecast it picked.
  const agenda = calendarLine(widgets, states, page, now.getTime());
  const kind = state?.spotlight && widget.size === "large" && weather && widget.forecast !== "none" ? (weather.show ?? "hourly") : null;
  return (
    <div className={`clock${kind ? " has-forecast" : ""}`}>
      <div className="clock-top">
        <time className="clock-time" dateTime={now.toISOString()}>
          <span className="clock-digits">
            <NumGroup>
              {digits.map((part, i) => (
                <span key={part.type}>
                  {i > 0 && separator}
                  <Num value={Number(part.value)} format={{ minimumIntegerDigits: part.value.length, useGrouping: false }} />
                </span>
              ))}
            </NumGroup>
          </span>
          {period && <span className="clock-period">{period}</span>}
        </time>
        <span className="clock-day">
          <span className="clock-date">{date}</span>
          {agenda && <span className="clock-agenda">{agenda}</span>}
        </span>
      </div>
      {weather && <ClockWeather data={weather} />}
      {weather && kind && <ClockForecast data={weather} kind={kind} />}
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
