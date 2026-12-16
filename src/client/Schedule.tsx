import { useState } from "react";
import { Sheet } from "../widgets/EditSheet.tsx";
import type { Place } from "../shared/sun.ts";
import { scheduleOf, slotAt, type Dynamic, type Stretch } from "../shared/wallpaper.ts";
import { pretend } from "./pretend.ts";

// A dynamic wallpaper's day, opened from its card in the wallpaper sheet:
// today's sunrise and sunset, how often it changes by day and by night, and a
// bar of the day with a tick at each change. A wallpaper of a dozen frames
// or fewer lists each one with its times too; Pittsburgh's 96 would only
// bury the answer.

const LIST_MAX = 12;
const DAY_MS = 86_400_000;

type Props = {
  name: string;
  dynamic: Dynamic;
  place: Place | null;
  // Whether the wall follows the sun now: `auto` with a place.
  following: boolean;
  active: boolean;
  // Null when this browser cannot change the wall.
  onChoose: (() => void) | null;
  onClose: () => void;
};

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

function span(ms: number): string {
  const total = Math.round(ms / 60_000);
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

// "every 12 min", or "every 11 to 14 min" when the frames sit unevenly.
function every(stretch: Stretch): string {
  const short = span(stretch.shortest);
  const long = span(stretch.longest);
  return short === long ? `every ${short}` : `every ${short} to ${long}`;
}

export function ScheduleSheet({ name, dynamic, place, following, active, onChoose, onClose }: Props) {
  const [now] = useState(() => pretend(Date.now()));
  const schedule = scheduleOf(dynamic, place, now);
  const { slots, rise, set, day, night } = schedule;
  const current = following ? slotAt(schedule, now) : null;
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  // Where a time falls on the bar, local midnight to midnight.
  const x = (ms: number) => `${((((ms - midnight) % DAY_MS) + DAY_MS) % DAY_MS) / DAY_MS * 100}%`;

  return (
    <Sheet label={`${name} schedule`} onClose={onClose}>
      <div className="sheet-body wps-body">
        <h2 className="sheet-title">{name}</h2>
        <p className="sheet-text">
          {slots.length} frames through the day.{" "}
          {rise !== null && set !== null
            ? `Here, the sun rises at ${clock(rise)} and sets at ${clock(set)} today, and the frames stretch to fit.`
            : place
              ? "The sun does not rise and set here today, so the frames follow the clock."
              : "With no place to find the sun by, the frames follow the clock. Add a clock or weather tile with a place, or a location."}
        </p>

        <dl className="wps-stats">
          {day && (
            <div>
              <dt>Daylight</dt>
              <dd>
                <span className="wps-num">{day.frames}</span> {day.frames === 1 ? "frame" : "frames"}, {day.frames === 1 ? `held ${span(day.longest)}` : `a new one ${every(day)}`}
              </dd>
            </div>
          )}
          {night && (
            <div>
              <dt>{day ? "Night" : "All day"}</dt>
              <dd>
                <span className="wps-num">{night.frames}</span> {night.frames === 1 ? "frame" : "frames"}, {night.frames === 1 ? `held ${span(night.longest)}` : `a new one ${every(night)}`}
              </dd>
            </div>
          )}
        </dl>

        <div className="wps-bar" aria-hidden="true">
          {rise !== null && set !== null && <span className="wps-light" style={rise > set ? undefined : { left: x(rise), width: `${((set - rise) / DAY_MS) * 100}%` }} />}
          {slots.map((slot) => (
            <span key={slot.frame.src} className={`wps-tick${current?.slot === slot ? " is-now-frame" : ""}`} style={{ left: x(slot.start) }} />
          ))}
          {following && <span className="wps-now" style={{ left: x(now) }} />}
        </div>
        <div className="wps-hours" aria-hidden="true">
          <span>12 AM</span>
          <span>6 AM</span>
          <span>Noon</span>
          <span>6 PM</span>
          <span>12 AM</span>
        </div>

        {current ? (
          <p className="sheet-text">
            {active ? "On the wall now" : "Now it would show"} frame {slots.indexOf(current.slot) + 1}, until {clock(current.until)}.
          </p>
        ) : (
          <p className="sheet-text">The wall holds one frame while the theme is fixed. Choose Auto to follow this schedule.</p>
        )}

        {slots.length <= LIST_MAX && (
          <ol className="wps-list">
            {slots.map((slot) => (
              <li key={slot.frame.src} className={current?.slot === slot ? "is-now" : undefined}>
                <img src={slot.frame.thumb ?? slot.frame.src} alt="" loading="lazy" />
                <span className="wps-num">{clock(slot.start)}</span>
                <span className="wps-until">to {clock(slot.end)}</span>
              </li>
            ))}
          </ol>
        )}

        <div className="sheet-actions">
          <button type="button" className="pill" onClick={onClose}>
            Close
          </button>
          {onChoose && (
            <button type="button" className="pill pill-dark" disabled={active} onClick={onChoose}>
              {active ? "On the wall" : "Use this wallpaper"}
            </button>
          )}
        </div>
      </div>
    </Sheet>
  );
}
