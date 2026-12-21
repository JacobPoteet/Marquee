import { useEffect, useState } from "react";
import type { ViewProps } from "../views.ts";
import { ADDED_MS, type AppResult, type ArrData, type Upcoming } from "./schema.ts";
import { ScrollText } from "../ScrollText.tsx";
import { Num } from "../Num.tsx";
import { motion } from "motion/react";
import { press } from "../press.tsx";

// One big number, or why there isn't one.
type Stat = { app: string; url: string; label: string; value: number } | { app: string; url: string; error: string };

function stat<T>(app: string, url: string, label: string, result: AppResult<T>, pick: (r: T) => number): Stat {
  return result.ok ? { app, url, label, value: pick(result) } : { app, url, error: result.error };
}

// The library at a glance: one big number per app, each a link to it, and a
// line underneath for what is missing or downloading. A large tile adds the
// next episodes and releases from the Sonarr and Radarr calendars. For half an
// hour after an import the whole tile becomes the list of what was added.
export function Arr({ widget, state }: ViewProps<"arr">) {
  const data = state?.data as ArrData | undefined;
  const now = useNow();
  if (!data) return null;

  const added = (data.added ?? []).filter((item) => now - Date.parse(item.at) < ADDED_MS);
  if (added.length > 0) return <JustAdded added={added} now={now} size={widget.size} />;

  const stats: Stat[] = [];
  if (widget.radarr && data.radarr) stats.push(stat("Radarr", widget.radarr.url, "Movies in Radarr", data.radarr, (r) => r.movies));
  if (widget.sonarr && data.sonarr) stats.push(stat("Sonarr", widget.sonarr.url, "Series in Sonarr", data.sonarr, (r) => r.series));
  if (widget.prowlarr && data.prowlarr) stats.push(stat("Prowlarr", widget.prowlarr.url, "Prowlarr grabs today", data.prowlarr, (r) => r.grabs));

  const large = widget.size === "large";

  return (
    <div className={`arr arr-${widget.size}`}>
      <div className="arr-main">
        <ul className="arr-stats">
          {stats.map((stat) => (
            <li key={stat.app}>
              <motion.a {...press} style={{ originX: 0 }} className="arr-stat" href={stat.url} rel="noreferrer">
                {"value" in stat ? (
                  <>
                    <span className="arr-number"><Num value={stat.value} /></span>
                    <span className="arr-label">{stat.label}</span>
                  </>
                ) : (
                  <>
                    <span className="arr-number arr-number-down">Not answering</span>
                    <span className="arr-label">
                      {stat.app}: {stat.error}
                    </span>
                  </>
                )}
              </motion.a>
            </li>
          ))}
        </ul>
        <p className="arr-foot">{summary(data)}</p>
      </div>
      {large && <Coming upcoming={data.upcoming} days={widget.days} />}
    </div>
  );
}

// "Nothing wanted or queued", or what there is: "12 missing, 2 downloading".
function summary(data: ArrData): string {
  let missing = 0;
  let queued = 0;
  for (const app of [data.sonarr, data.radarr]) {
    if (app?.ok) {
      missing += app.missing;
      queued += app.queued;
    }
  }
  const failures = data.prowlarr?.ok ? data.prowlarr.failures : 0;
  const parts = [
    missing > 0 && `${missing} missing`,
    queued > 0 && `${queued} downloading`,
    failures > 0 && `${failures} failed ${failures === 1 ? "search" : "searches"} today`,
  ].filter(Boolean);
  if (parts.length === 0) return "Nothing wanted or queued";
  const text = parts.join(", ");
  return text[0]!.toUpperCase() + text.slice(1);
}

// The clock the tile reads, a minute at a time, so "4 min ago" moves on and
// the list gives way to the numbers once its imports are half an hour old.
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

// What Sonarr and Radarr imported in the last half hour, in place of the
// numbers. Rows that do not fit wrap into a column the tile clips, so none
// shows cut in half.
function JustAdded({ added, now, size }: { added: Upcoming[]; now: number; size: string }) {
  return (
    <section className={`arr arr-${size} arr-added`} aria-label="Just added">
      <h3 className="arr-added-title">Just added</h3>
      <ul className="arr-added-list">
        {added.map((item) => (
          <li key={`${item.app}${item.title}${item.detail}`} className="arr-coming-item">
            <ScrollText className="arr-coming-name">{item.title}</ScrollText>
            <span className="arr-coming-detail">
              {item.detail}, {item.app === "sonarr" ? "Sonarr" : "Radarr"}, {ago(Date.parse(item.at), now)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ago(then: number, now: number): string {
  const minutes = Math.round((now - then) / 60_000);
  return minutes < 1 ? "just now" : `${minutes} min ago`;
}

function Coming({ upcoming, days }: { upcoming: Upcoming[]; days: number }) {
  return (
    <section className="arr-coming" aria-label="Coming up">
      <h3 className="arr-coming-title">Coming up</h3>
      {upcoming.length === 0 ? (
        <p className="arr-coming-empty">Nothing in the next {days === 1 ? "day" : `${days} days`}</p>
      ) : (
        <ul>
          {upcoming.map((item) => (
            <li key={`${item.app}${item.title}${item.detail}${item.at}`} className="arr-coming-item">
              <ScrollText className="arr-coming-name">{item.title}</ScrollText>
              <span className="arr-coming-detail">
                {item.detail}, {when(item.at, item.app === "radarr")}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// "today at 9 pm", "tomorrow", "Thursday". Radarr dates are whole days, so
// they get no time.
function when(at: string, dateOnly: boolean): string {
  const date = new Date(at);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const day = new Date(date);
  day.setHours(0, 0, 0, 0);
  const diff = Math.round((day.getTime() - today.getTime()) / 86_400_000);
  const time = date.toLocaleTimeString([], { hour: "numeric", minute: date.getMinutes() ? "2-digit" : undefined }).toLowerCase();
  const name = diff <= 0 ? "today" : diff === 1 ? "tomorrow" : date.toLocaleDateString([], { weekday: diff < 7 ? "long" : undefined, month: diff < 7 ? undefined : "short", day: diff < 7 ? undefined : "numeric" });
  return dateOnly ? name : `${name} at ${time}`;
}
