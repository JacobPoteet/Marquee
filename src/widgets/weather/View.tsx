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
          {data.hours.map((hour, i) => {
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

// The large clock's forecast: the next 12 hours, or the next 10 days, as a
// row of columns across the tile. A day's column carries its high over its
// low, and its chance of rain when there is one worth saying.
export function ClockForecast({ data, kind }: { data: WeatherData; kind: "hourly" | "days" }) {
  return (
    <section key={kind} className={`clock-fc clock-fc-${kind}`}>
      <h3 className="clock-fc-title">{kind === "hourly" ? "Next 12 hours" : `Next ${data.days.length} days`}</h3>
      {kind === "hourly" ? (
        <ol className="clock-fc-row" style={{ "--fc-count": data.hours.length } as CSSProperties}>
          {data.hours.map((hour, i) => {
            const sky = condition(hour.code);
            return (
              <li key={hour.at} title={`${sky.words}${hour.rain >= 20 ? `, ${hour.rain}% chance of rain` : ""}`}>
                <span className="clock-fc-at">{i === 0 ? "Now" : hourLabel(hour.at)}</span>
                <WeatherIcon className="clock-fc-icon" icon={sky.icon} day={hour.day} motion="subtle" phase={i * 0.7} />
                <span className="clock-fc-high">{hour.temp}°</span>
                <span className="clock-fc-rain">{hour.rain >= 20 ? `${hour.rain}%` : ""}</span>
              </li>
            );
          })}
        </ol>
      ) : (
        <ol className="clock-fc-row" style={{ "--fc-count": data.days.length } as CSSProperties}>
          {data.days.map((day) => {
            const sky = condition(day.code);
            return (
              <li key={day.date} title={`${sky.words}${day.rain >= 20 ? `, ${day.rain}% chance of rain` : ""}`}>
                <span className="clock-fc-at">{dayLabel(day.date)}</span>
                <WeatherIcon className="clock-fc-icon" icon={sky.icon} />
                <span className="clock-fc-high">{day.high}°</span>
                <span className="clock-fc-low">{day.low}°</span>
                <span className="clock-fc-rain">{day.rain >= 20 ? `${day.rain}%` : ""}</span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

const hourLabel = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric" }).replace(/\s?([AP])M$/i, (_, p: string) => p.toLowerCase());
// The date is the place's own calendar day; read it at noon UTC so no zone
// moves it to the day before.
const dayLabel = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString([], { weekday: "short", timeZone: "UTC" });
