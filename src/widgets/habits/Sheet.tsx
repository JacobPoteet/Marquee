import { useEffect, useState } from "react";
import type { EditApi } from "../../client/useEdit.ts";
import { openSettings } from "../../client/openSettings.ts";
import { Sheet } from "../EditSheet.tsx";
import { Bow, Row, Weeks } from "./parts.tsx";
import type { HabitsData } from "./schema.ts";
import { useTicks, useTurned } from "./useHabits.ts";
import { dayCount } from "./words.ts";

// Every habit and its last twelve weeks. A button at the wall's edge opens
// it, so there is always somewhere to tick a walk, whether or not the tile
// is up. It lives beside the wall rather than in the tile, which may leave
// while it is open.

export const SHOW_HABITS = "marquee-habits";

export function HabitsButton({ data, edit, left }: { data: HabitsData | null; edit: EditApi; left: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(SHOW_HABITS, show);
    return () => window.removeEventListener(SHOW_HABITS, show);
  }, []);
  if (!data) return null;
  return (
    <>
      <button type="button" className="backdrop-next near" style={{ left }} onClick={() => setOpen(true)} aria-label="Every day" title="Every day">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 12.5l5 5L20 6.5" />
        </svg>
      </button>
      {open && <HabitsSheet data={data} edit={edit} onClose={() => setOpen(false)} />}
    </>
  );
}

function HabitsSheet({ data, edit, onClose }: { data: HabitsData; edit: EditApi; onClose: () => void }) {
  const ticks = useTicks(data, edit);
  const fresh = useTurned(ticks.all);
  const missed = data.habits.filter((habit) => habit.missed);
  return (
    <Sheet label="Every day" onClose={onClose}>
      <div className="sheet-body hb-sheet">
        {ticks.all ? <Bow day={data.day} count={ticks.habits.length} full={Math.max(1, data.full)} fresh={fresh} /> : <h2 className="sheet-title">Every day</h2>}
        <ul className={`hb-history${ticks.habits.length > 3 ? " is-many" : ""}`}>
          {ticks.habits.map((habit) => (
            <li key={habit.id}>
              <Row habit={habit} today={data.day} ticks={ticks} dots={0} />
              <div className="hb-record">
                <Weeks habit={habit} today={data.day} />
                <dl>
                  <div>
                    <dt>Last 28 days</dt>
                    <dd>{habit.of > 0 ? `${habit.kept} of ${habit.of}` : "Starts today"}</dd>
                  </div>
                  <div>
                    <dt>Best streak</dt>
                    <dd>{habit.best > 0 ? dayCount(Math.max(habit.best, habit.streak)) : "None yet"}</dd>
                  </div>
                </dl>
              </div>
            </li>
          ))}
        </ul>
        <p className="hb-key">
          <i className="is-done" /> Done <i className="is-missed" /> Missed. One missed day keeps a streak; two in a row end it.
        </p>
        {ticks.able && missed.length > 0 && (
          <div className="hb-mend">
            <span className="sheet-text">Did it yesterday?</span>
            {missed.map((habit) => (
              <button key={habit.id} type="button" className="pill" onClick={() => ticks.mend(habit)}>
                {habit.name}
              </button>
            ))}
          </div>
        )}
        {ticks.problem && <p className="sheet-error">{ticks.problem}</p>}
        <div className="sheet-actions">
          {ticks.able && (
            <button
              type="button"
              className="pill"
              onClick={() => {
                onClose();
                openSettings({ tab: "widgets", widget: "habits" });
              }}
            >
              Change the list
            </button>
          )}
          <button type="button" className="pill pill-dark" onClick={onClose}>
            Close
          </button>
        </div>
        {ticks.dialog}
      </div>
    </Sheet>
  );
}
