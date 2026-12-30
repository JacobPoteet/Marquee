import { useEffect, useRef, useState } from "react";
import { clockFormat, timeOf } from "../../client/daily/rules.ts";
import type { EditApi } from "../../client/useEdit.ts";
import type { DayEntries, Entry, EntryBlock, EntryRun } from "../../shared/journal.ts";
import { Sheet, useUnlock } from "../EditSheet.tsx";
import type { Widget } from "../schemas.ts";
import { ago, longDate, mediaLine, weekday } from "./words.ts";

// The window a day's entries open in. It lives beside the wall rather than in
// the tile, which may leave while someone is reading. The words are asked for
// one day at a time, and the server gives them only to the PC it runs on.

type Asked = { widget: string; days: string[]; day: string; memory: boolean; today: string };

const OPEN = "marquee-journal-open";
// With nobody touching it, a diary does not stay open on the wall.
const IDLE = 5 * 60_000;
const LOST = "Marquee is not answering";

export const openEntries = (asked: Asked) => window.dispatchEvent(new CustomEvent(OPEN, { detail: asked }));

export function JournalReader({ widgets, edit }: { widgets: readonly Widget[]; edit: EditApi }) {
  const [asked, setAsked] = useState<Asked | null>(null);
  const { gated, dialog } = useUnlock(edit);
  useEffect(() => {
    const open = (event: Event) => gated(() => setAsked((event as CustomEvent<Asked>).detail));
    window.addEventListener(OPEN, open);
    return () => window.removeEventListener(OPEN, open);
  }, [gated]);
  return (
    <>
      {dialog}
      {asked && <Reader {...asked} hour12={clockFormat(widgets)} onClose={() => setAsked(null)} />}
    </>
  );
}

type Found = { day: string; entries: Entry[] | null; problem: string | null };

function Reader({ widget, days, day: first, memory, today, hour12, onClose }: Asked & { hour12: boolean; onClose: () => void }) {
  const [day, setDay] = useState(first);
  const [found, setFound] = useState<Found | null>(null);
  const at = days.indexOf(day);
  const body = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const leave = new AbortController();
    void entriesOf(widget, day, memory, leave.signal).then((next) => {
      if (leave.signal.aborted) return;
      setFound(next);
      body.current?.scrollTo(0, 0);
    });
    return () => leave.abort();
  }, [widget, day, memory]);

  useEffect(() => {
    let timer = setTimeout(onClose, IDLE);
    const stay = () => {
      clearTimeout(timer);
      timer = setTimeout(onClose, IDLE);
    };
    const signs = ["pointermove", "pointerdown", "keydown", "wheel"] as const;
    for (const sign of signs) window.addEventListener(sign, stay, { passive: true });
    return () => {
      clearTimeout(timer);
      for (const sign of signs) window.removeEventListener(sign, stay);
    };
  }, [onClose]);

  useEffect(() => {
    const turn = (event: KeyboardEvent) => {
      const next = event.key === "ArrowLeft" ? days[at - 1] : event.key === "ArrowRight" ? days[at + 1] : undefined;
      if (!next || event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      setDay(next);
    };
    window.addEventListener("keydown", turn);
    return () => window.removeEventListener("keydown", turn);
  }, [days, at]);

  const shown = found?.day === day ? found : null;
  return (
    <Sheet label={`Journal, ${longDate(day)}`} onClose={onClose}>
      <div className="jr-reader">
        <header className="jr-head">
          <div>
            <h2 className="jr-date">{longDate(day)}</h2>
            <p className="jr-when">
              {weekday(day)}, {ago(day, today).toLowerCase()}
            </p>
          </div>
          <span className="jr-turns">
            {days.length > 1 && (
              <>
                <Turn label="Earlier" path="M14.5 5.5L8 12l6.5 6.5" to={days[at - 1]} onTurn={setDay} />
                <Turn label="Later" path="M9.5 5.5L16 12l-6.5 6.5" to={days[at + 1]} onTurn={setDay} />
              </>
            )}
            <button type="button" className="jr-turn" data-escape aria-label="Close" title="Close" onClick={onClose}>
              <Icon path="M6.5 6.5l11 11M17.5 6.5l-11 11" />
            </button>
          </span>
        </header>
        <div className="jr-page" ref={body} tabIndex={0} aria-live="polite" aria-busy={!shown}>
          {shown?.problem && <p className="jr-problem">{shown.problem}.</p>}
          {shown?.entries?.length === 0 && <p className="jr-when">This entry is no longer in Day One.</p>}
          {shown?.entries?.map((entry, i) => <Written key={i} entry={entry} hour12={hour12} />)}
        </div>
      </div>
    </Sheet>
  );
}

const Icon = ({ path }: { path: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d={path} />
  </svg>
);

function Turn({ label, path, to, onTurn }: { label: string; path: string; to: string | undefined; onTurn: (day: string) => void }) {
  return (
    <button type="button" className="jr-turn" disabled={!to} aria-label={to ? `${label}: ${longDate(to)}` : label} title={to && longDate(to)} onClick={() => to && onTurn(to)}>
      <Icon path={path} />
    </button>
  );
}

function Written({ entry, hour12 }: { entry: Entry; hour12: boolean }) {
  const about = [entry.time && timeOf(new Date(2000, 0, 1, Number(entry.time.slice(0, 2)), Number(entry.time.slice(3))).getTime(), hour12), entry.journal, ...entry.tags.map((tag) => `#${tag}`)].filter(Boolean);
  const media = mediaLine(entry.media);
  return (
    <article className="jr-entry">
      {about.length > 0 && <p className="jr-about">{about.join("  ·  ")}</p>}
      {entry.blocks.map((block, i) => (
        <Line key={i} block={block} />
      ))}
      {media && <p className="jr-about">{media}</p>}
    </article>
  );
}

function Line({ block: { kind, runs, mark, gap } }: { block: EntryBlock }) {
  const className = `jr-line is-${kind}${gap ? " is-apart" : ""}`;
  if (kind === "rule") return <hr className={className} />;
  const words = runs.map((run, i) => <Words key={i} run={run} />);
  if (kind === "heading") return <h3 className={className}>{words}</h3>;
  if (kind === "quote") return <blockquote className={className}>{words}</blockquote>;
  return (
    <p className={className}>
      {mark && <span className="jr-mark">{mark}</span>}
      <span>{words}</span>
    </p>
  );
}

function Words({ run: { text, bold, italic, strike, code } }: { run: EntryRun }) {
  let words = <>{text}</>;
  if (code) words = <code>{words}</code>;
  if (strike) words = <s>{words}</s>;
  if (italic) words = <em>{words}</em>;
  if (bold) words = <strong>{words}</strong>;
  return words;
}

async function entriesOf(widget: string, day: string, memory: boolean, signal: AbortSignal): Promise<Found> {
  try {
    const response = await fetch(`/api/journal/entries?${new URLSearchParams({ widget, day, ...(memory && { memory: "1" }) })}`, { signal });
    const answer = (await response.json()) as DayEntries & { error?: string };
    return response.ok ? { day, entries: answer.entries, problem: null } : { day, entries: null, problem: answer.error ?? LOST };
  } catch {
    return { day, entries: null, problem: LOST };
  }
}
