import { useEffect, useId, useState } from "react";
import { dailySchema, dayOf, type DailyInfo, type DailySettings as Change } from "../../shared/daily.ts";
import type { DayOneJournals } from "../../shared/journal.ts";
import { MAX_PROMPT, PROOF_PROMPT } from "../../shared/proof.ts";
import type { DashboardConfig } from "../../shared/schema.ts";
import { useUnlock } from "../../widgets/EditSheet.tsx";
import { Choice } from "../Choice.tsx";
import { openSettings } from "../openSettings.ts";
import type { EditApi } from "../useEdit.ts";
import { BookButton } from "./BookButton.tsx";
import { Trouble } from "./Trouble.tsx";

// The settings window's Daily page tab. These settings belong to
// the wall rather than this PC, so they go into dashboard.yaml.

const DEFAULTS = dailySchema.parse({ enabled: false });
const UNTOUCHED = [15, 30, 0];
const MINUTES = [5, 10, 15, 20];

export function DailySettings({ config, edit, onBook, onWall }: { config: DashboardConfig; edit: EditApi; onBook: () => void; onWall: boolean }) {
  const daily = config.daily ?? DEFAULTS;
  const [problem, setProblem] = useState<string | null>(null);
  const { gated, dialog } = useUnlock(edit);
  const [asked, setAsked] = useState(0);
  const about = useAbout(daily.book, asked);
  // The first change writes the `daily:` block, which on its own would turn
  // the page on; choosing an opening is not asking for that.
  const set = (change: Change) => gated(() => void edit.sendDaily(config.daily ? change : { enabled: false, ...change }).then(setProblem));
  const check = (key: "enabled" | "bell" | "heading" | "proofread" | "calendar" | "weather" | "overnight", label: string) => (
    <label className="check">
      <input type="checkbox" checked={daily[key]} disabled={!edit.enabled} onChange={(event) => set({ [key]: event.target.checked })} />
      {label}
    </label>
  );
  // A value from dashboard.yaml that the sheet has no button for gets one.
  const with_ = (values: number[], value: number) => [...new Set([...values, value])].sort((a, b) => (a || Infinity) - (b || Infinity));

  return (
    <>
      <h2 className="sheet-title">Daily page</h2>
      <p className="sheet-text">A passage to read, the day ahead and a timer to write by, the first time you open Marquee each day.</p>
      {check("enabled", "Show a daily page")}
      {daily.enabled && (
        <>
          <div className="st-row">
            <span className="st-label">
              {about?.book?.title ?? "No book yet"}
              <span className="sheet-text dp-about">{bookLine(about)}</span>
            </span>
            <BookButton
              edit={edit}
              label={daily.book ? "Choose another" : "Choose a book"}
              className="pill st-small"
              onBook={() => {
                setAsked((n) => n + 1);
                onBook();
              }}
            />
          </div>
          <div className="st-row">
            <label className="st-label" htmlFor="st-day-start">
              A new day starts at
            </label>
            <input id="st-day-start" className="field field-small st-time" type="time" max="11:59" value={daily.day_start} disabled={!edit.enabled} onChange={(event) => event.target.value && set({ day_start: event.target.value })} />
          </div>
          <div className="st-row">
            <span className="st-label">First open of the day</span>
            <Choice
              options={[
                { key: "page", label: "Show the page" },
                { key: "button", label: "Show the button" },
              ]}
              value={daily.open}
              label="First open of the day"
              onPick={(open) => set({ open })}
            />
          </div>
          <div className="st-row">
            <span className="st-label">
              If nobody touches it
              <span className="sheet-text dp-about">The wall comes back and the button waits.</span>
            </span>
            <Choice options={with_(UNTOUCHED, daily.untouched).map((key) => ({ key, label: key ? `${key} min` : "Stay" }))} value={daily.untouched} label="If nobody touches it" onPick={(untouched) => set({ untouched })} />
          </div>
          <div className="st-row">
            <span className="st-label">Writing time</span>
            <Choice options={with_(MINUTES, daily.minutes).map((key) => ({ key, label: `${key} min` }))} value={daily.minutes} label="Writing time" onPick={(minutes) => set({ minutes })} />
          </div>
          <WriteIn key={daily.journal ?? ""} journal={daily.journal} disabled={!edit.enabled} unlocked={edit.unlocked} onPick={(journal) => set({ journal })} />
          {daily.journal && (
            <>
              <div className="st-row">
                <label className="st-label" htmlFor="st-tag">
                  Tag each entry
                </label>
                <input
                  id="st-tag"
                  key={daily.tag ?? ""}
                  className="field field-small"
                  defaultValue={daily.tag ?? ""}
                  placeholder="None"
                  disabled={!edit.enabled}
                  onBlur={(event) => event.target.value.trim() !== (daily.tag ?? "") && set({ tag: event.target.value.trim() || null })}
                  onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
                />
              </div>
              {check("heading", "Head each entry with the passage’s title")}
              {check("proofread", "Have Claude correct the spelling and grammar as you save")}
              {daily.proofread && <Prompt key={daily.proofread_prompt ?? ""} prompt={daily.proofread_prompt} disabled={!edit.enabled} unlocked={edit.unlocked} onSet={(proofread_prompt) => set({ proofread_prompt })} />}
            </>
          )}
          {check("bell", "Ring a soft bell when the time is up")}
          <div className="st-row">
            <span className="st-label">Beside the passage</span>
            <span className="dp-checks">
              {check("calendar", "Calendar")}
              {check("weather", "Weather and sunset")}
              {check("overnight", "Overnight")}
            </span>
          </div>
        </>
      )}
      <div className="st-row">
        <span className="st-label">
          Opening
          <span className="sheet-text dp-about">{OPENINGS[daily.opening]}</span>
        </span>
        <Choice
          options={[
            { key: "full", label: "Full" },
            { key: "short", label: "Short" },
            { key: "off", label: "Off" },
          ]}
          value={daily.opening}
          label="Opening"
          onPick={(opening) => set({ opening })}
        />
      </div>
      {onWall && edit.enabled && config.pages[0]?.widgets.some((widget) => widget.type === "habits") && (
        <div className="st-row">
          <span className="st-label">
            Every day
            <span className="sheet-text dp-about">The list to tick, here and on the wall.</span>
          </span>
          <button type="button" className="pill st-small" onClick={() => openSettings({ tab: "widgets", widget: "habits" })}>
            Change the list
          </button>
        </div>
      )}
      {!edit.enabled && <p className="sheet-text">Changing these takes MARQUEE_EDIT_CODE in .env.</p>}
      {problem && (
        <p className="sheet-error" role="alert">
          {problem}
        </p>
      )}
      {dialog}
    </>
  );
}

// Where the writing goes. Only the PC that runs Marquee can list the journals,
// so any other screen leaves this out.
function WriteIn({ journal, disabled, unlocked, onPick }: { journal: string | undefined; disabled: boolean; unlocked: boolean; onPick: (journal: string | null) => void }) {
  const id = useId();
  const [found, setFound] = useState<DayOneJournals | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/journal/journals")
      .then((response) => (response.ok ? (response.json() as Promise<DayOneJournals>) : null))
      .then((next) => live && next && setFound(next))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [unlocked]);
  if (!found) return null;
  // A name two journals share says nothing, so those go by their id.
  const keyOf = ({ id, name }: { id: string; name: string }) => (found.journals.filter((other) => other.name.toLowerCase() === name.toLowerCase()).length > 1 ? id : name);
  const current = found.journals.find((each) => each.id === journal || each.name.toLowerCase() === journal?.toLowerCase());
  return (
    <div className="st-row">
      <label className="st-label" htmlFor={id}>
        Write in
        <span className="sheet-text dp-about">{found.problem ?? "By hand, or on the page and into a Day One journal."}</span>
      </label>
      <select id={id} className="field field-small" value={current ? keyOf(current) : (journal ?? "")} disabled={disabled || (found.journals.length === 0 && !journal)} onChange={(event) => onPick(event.target.value || null)}>
        <option value="">By hand</option>
        {journal && !current && <option value={journal}>{journal}</option>}
        {found.journals.map((each) => (
          <option key={each.id} value={keyOf(each)}>
            {each.name}
          </option>
        ))}
      </select>
    </div>
  );
}

// What Claude is told, and why it cannot be asked, when that is so.
function Prompt({ prompt, disabled, unlocked, onSet }: { prompt: string | undefined; disabled: boolean; unlocked: boolean; onSet: (prompt: string | null) => void }) {
  const id = useId();
  const [text, setText] = useState(prompt ?? PROOF_PROMPT);
  const [trouble, setTrouble] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/journal/proofreader")
      .then((response) => (response.ok ? (response.json() as Promise<{ problem: string | null }>) : null))
      .then((next) => live && next && setTrouble(next.problem))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [unlocked]);
  // Left empty or as it came, it follows Marquee's own.
  const save = (next: string) => {
    const wanted = next.trim() === "" || next.trim() === PROOF_PROMPT ? null : next.trim();
    if (wanted === null) setText(PROOF_PROMPT);
    if (wanted !== (prompt ?? null)) onSet(wanted);
  };
  return (
    <div className="dp-prompt-set">
      <label className="st-label" htmlFor={id}>
        What Claude is told
        <span className="sheet-text dp-about">Your page goes to Claude through Claude Code on this PC. Marquee drops any change bigger than a few words.</span>
      </label>
      {trouble && (
        <p className="sheet-error" role="alert">
          <Trouble words={trouble} />
        </p>
      )}
      <textarea id={id} className="field" rows={9} maxLength={MAX_PROMPT} value={text} disabled={disabled} onChange={(event) => setText(event.target.value)} onBlur={() => save(text)} />
      {text.trim() !== PROOF_PROMPT && (
        <button type="button" className="pill st-small" disabled={disabled} onClick={() => save("")}>
          Use Marquee’s own
        </button>
      )}
    </div>
  );
}

const OPENINGS = {
  full: "The wallpaper goes from night to day before the first page, and fades up after that.",
  short: "The wallpaper fades up and the tiles follow.",
  off: "The wall is there at once.",
};

function bookLine(about: DailyInfo | null): string {
  if (!about) return "";
  if (!about.book) return about.problem ?? "Any EPUB with an entry under each date, such as a daily meditation.";
  const { count } = about.book;
  const found = `${count} ${count === 1 ? "passage" : "passages"} found`;
  return about.passage ? `${found}. Today’s is there.` : `${found}, but none for today.`;
}

function useAbout(book: string | undefined, asked: number): DailyInfo | null {
  const [about, setAbout] = useState<DailyInfo | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`/api/daily?day=${dayOf(Date.now(), "00:00")}`)
      .then((response) => (response.ok ? (response.json() as Promise<DailyInfo>) : null))
      .then((next) => live && next && setAbout(next))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [book, asked]);
  return about;
}
