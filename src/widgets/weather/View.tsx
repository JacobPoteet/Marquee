import type { CSSProperties } from "react";
import type { ViewProps } from "../views.ts";
import { condition, intensity } from "./conditions.ts";
import { WeatherIcon } from "./Icon.tsx";
import { Sky } from "./Sky.tsx";
import { Num } from "../Num.tsx";
import type { WeatherData } from "./location.ts";

// Now in big serif with the sky and today's range; the next 12 hours across
// the tile; and, on tall and large tiles, the next five days. The weather now
// is a small living sky (Sky.tsx). The hourly icons stir a little, each hour
// out of step with the next, and the daily row stays still.
export function Weather({ widget, state }: ViewProps<"weather">) {
  const data = state?.data as WeatherData | undefined;
  if (!data) return null;
  const now = condition(data.now.code);
  const showHours = widget.size !== "small";
  const showDays = widget.size === "tall" || widget.size === "large";

  return (
    <div className={`wx wx-${widget.size}`}>
      <div className="wx-now">
        <Sky className="wx-now-scene" icon={now.icon} day={data.now.day} intensity={intensity(data.now.code)} />
        <span className="wx-now-temp"><Num value={data.now.temp} suffix="°" /></span>
        <span className="wx-now-words">
          <span className="wx-now-sky">{now.words}</span>
          <span>
            High {data.today.high}°, low {data.today.low}°
          </span>
          {widget.size !== "small" && (
            <span className="wx-now-more">
              Feels like {data.now.feels}°{data.today.rain >= 20 ? `, ${data.today.rain}% chance of rain` : ""}
            </span>
          )}
        </span>
      </div>
      {showHours && (
        <ol className="wx-hours" aria-label="The next 12 hours">
          {data.hours.slice(0, 12).map((hour, i) => {
            const sky = condition(hour.code);
            return (
              <li key={hour.at} title={`${sky.words}${hour.rain >= 20 ? `, ${hour.rain}% chance of rain` : ""}`}>
                <span className="wx-hour-at">{i === 0 ? "Now" : hourLabel(hour.at)}</span>
                <WeatherIcon className="wx-hour-icon" icon={sky.icon} day={hour.day} motion="subtle" phase={i * 0.7} />
                <span className="wx-hour-temp">{hour.temp}°</span>
              </li>
            );
          })}
        </ol>
      )}
      {showDays && (
        <ol className="wx-days" aria-label="The next five days">
          {data.days.slice(0, 5).map((day) => {
            const sky = condition(day.code);
            return (
              <li key={day.date} title={sky.words}>
                <span className="wx-day-name">{dayLabel(day.date)}</span>
                <WeatherIcon className="wx-day-icon" icon={sky.icon} />
                <span className="wx-day-rain">{day.rain >= 20 ? `${day.rain}%` : ""}</span>
                <span className="wx-day-range">
                  {day.high}° <span className="wx-day-low">{day.low}°</span>
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

// The clock's weather line: the canvas puts now and today's range under the
// date. Nothing shows until a forecast arrives, and a failed one keeps the
// last forecast or shows nothing, so the time is never lost to it.
export function ClockWeather({ data }: { data: WeatherData }) {
  const now = condition(data.now.code);
  return (
    <div className="clock-wx">
      <Sky className="clock-wx-scene" icon={now.icon} day={data.now.day} intensity={intensity(data.now.code)} />
      <span className="clock-wx-temp"><Num value={data.now.temp} suffix="°" /></span>
      <span className="clock-wx-words">
        <span className="clock-wx-sky">{now.words}</span>
        <span>
          High {data.today.high}°, low {data.today.low}°
        </span>
      </span>
    </div>
  );
}

// The large clock's forecast across the tile: a column per three hours or a
// day with
// its name and sky on top, a chart that takes whatever height is left, and
// any chance of rain worth saying at the foot. Hours draw the temperature as
// a line with each hour's figure on it; days draw a bar from the low to the
// high, all on one scale, so a cold day sits low.
export function ClockForecast({ data, kind }: { data: WeatherData; kind: "hourly" | "days" }) {
  const columns =
    kind === "hourly"
      ? data.hours.filter((_, i) => i % 3 === 0).map((hour, i) => ({ key: hour.at, label: i === 0 ? "Now" : hourLabel(hour.at), code: hour.code, day: hour.day, high: hour.temp, low: null as number | null, rain: hour.rain }))
      : data.days.map((day) => ({ key: day.date, label: dayLabel(day.date), code: day.code, day: true, high: day.high, low: day.low as number | null, rain: day.rain }));
  const count = columns.length;
  const values = columns.flatMap((c) => (c.low === null ? [c.high] : [c.high, c.low]));
  const lo = Math.min(...values);
  const span = Math.max(...values) - lo || 1;
  // Height on the chart, as a share from the bottom, leaving room for the
  // figures: above the line for hours, above and below the bar for days.
  const [floor, room] = kind === "hourly" ? [0.08, 0.62] : [0.26, 0.48];
  const at = (v: number) => floor + ((v - lo) / span) * room;
  const x = (i: number) => (i + 0.5) / count;
  const style = { "--fc-count": count } as CSSProperties;

  return (
    <section key={kind} className={`clock-fc clock-fc-${kind}`}>
      <h3 className="clock-fc-title">{kind === "hourly" ? "Next 24 hours" : `Next ${count} days`}</h3>
      <ol className="clock-fc-head" style={style}>
        {columns.map((c, i) => {
          const sky = condition(c.code);
          return (
            <li key={c.key} title={`${sky.words}${c.rain >= 20 ? `, ${c.rain}% chance of rain` : ""}`}>
              <span className="clock-fc-at">{c.label}</span>
              <WeatherIcon className="clock-fc-icon" icon={sky.icon} day={c.day} motion={kind === "hourly" ? "subtle" : undefined} phase={i * 0.7} />
            </li>
          );
        })}
      </ol>
      <div className="clock-fc-chart" aria-hidden="true">
        {kind === "hourly" && (
          <svg className="clock-fc-line" viewBox="0 0 1 1" preserveAspectRatio="none">
            <polygon className="clock-fc-area" points={`${x(0)},1 ${columns.map((c, i) => `${x(i)},${1 - at(c.high)}`).join(" ")} ${x(count - 1)},1`} />
            <polyline points={columns.map((c, i) => `${x(i)},${1 - at(c.high)}`).join(" ")} fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </svg>
        )}
        {columns.map((c, i) =>
          c.low === null ? (
            <span key={c.key} className="clock-fc-point" style={{ left: `${x(i) * 100}%`, bottom: `${at(c.high) * 100}%` }}>
              <span className="clock-fc-high">{c.high}°</span>
            </span>
          ) : (
            <span key={c.key} className="clock-fc-bar" style={{ left: `${x(i) * 100}%`, bottom: `${at(c.low) * 100}%`, height: `${(at(c.high) - at(c.low)) * 100}%` }}>
              <span className="clock-fc-high">{c.high}°</span>
              <span className="clock-fc-low">{c.low}°</span>
            </span>
          ),
        )}
      </div>
      <ol className="clock-fc-foot" style={style}>
        {columns.map((c) => (
          <li key={c.key} className="clock-fc-rain">{c.rain >= 20 ? `${c.rain}%` : ""}</li>
        ))}
      </ol>
    </section>
  );
}

const hourLabel = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric" }).replace(/\s?([AP])M$/i, (_, p: string) => p.toLowerCase());
// The date is the place's own calendar day; read it at noon UTC so no zone
// moves it to the day before.
const dayLabel = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString([], { weekday: "short", timeZone: "UTC" });
