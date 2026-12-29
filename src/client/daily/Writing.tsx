import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { AnimatePresence, motion, type Variants } from "motion/react";
import type { DashboardConfig, WidgetStates } from "../../shared/schema.ts";
import { wordCount, type Sent } from "../../shared/journal.ts";
import { Dots } from "../../widgets/habits/parts.tsx";
import type { HabitsData } from "../../widgets/habits/schema.ts";
import { habitsOn, useTicks } from "../../widgets/habits/useHabits.ts";
import { dayCount } from "../../widgets/habits/words.ts";
import { pretend } from "../pretend.ts";
import type { EditApi } from "../useEdit.ts";
import { CALM, Fold, lessMotion, Soft, useQuiet, useTravel } from "./calm.tsx";
import { clockFormat, doneShare, isDone, timeParts, timerWords, type Timer } from "./rules.ts";
import type { DailyApi } from "./useDaily.ts";
import { falloff, sunAt } from "./sun.ts";
import { useHand, type JournalApi } from "./useJournal.ts";
import { useNow } from "./useNow.ts";

// Saved words lift off toward the sun; put away for a pen, they only fade.
const INK: Variants = {
  away: { opacity: 0 },
  here: { opacity: 1, transition: { duration: 1.4, delay: 0.7 } },
  gone: (kept: boolean) => (kept ? { opacity: 0, y: "-3.5rem", filter: "blur(6px)", transition: { duration: 1.9, ease: "easeInOut" } } : { opacity: 0, transition: { duration: 0.6 } }),
};

// The writing screen: the sun crosses the sky once in the time you gave
// yourself. Under it there is a line to write by hand to or, with a Day One
// journal set, a page to type on. Saving lets the sun set early.

type Props = { daily: DailyApi; config: DashboardConfig; states: WidgetStates; edit: EditApi; journal: JournalApi | null };

export function Writing({ daily, config, states, edit, journal }: Props) {
  const { timer, info } = daily;
  const now = useNow(250, true);
  const [hand, setHand] = useHand();
  // Saved just now, or before a reload of a screen that was done.
  const [saved, setSaved] = useState<boolean | null>(null);
  const done = timer !== null && isDone(timer, now);
  const quiet = useQuiet(done);
  const time = useRef<HTMLTimeElement>(null);
  useTravel(time);
  if (!timer) return null;

  const widgets = config.pages[0]?.widgets ?? [];
  const habits = habitsOn(widgets, states);
  const { digits, period } = timeParts(pretend(now), clockFormat(widgets));
  const kept = journal !== null && journal.sent !== null && journal.text === "" && (saved ?? (done && !hand));
  const mode = kept ? "kept" : journal && !hand ? "ink" : "hand";
  const title = info?.passage?.title;

  const save = async () => {
    if (!journal || journal.busy || journal.words === 0) return;
    // Said first, so the page never shows empty between saving and saved.
    setSaved(true);
    if (await journal.save()) daily.wrote();
    else setSaved(null);
  };
  const more = () => {
    setSaved(false);
    daily.more();
  };
  // A press on the empty sky is no reason to lose the caret.
  const onPress = (event: MouseEvent) => {
    if (mode === "ink" && !(event.target as Element).closest("button, textarea, a, dialog")) event.preventDefault();
  };

  return (
    <div className={`dp-writing is-${mode}${done ? " is-done" : ""}${quiet ? " is-quiet" : ""}`} role="region" aria-label="Writing" onMouseDown={onPress}>
      <div className="dp-veil" />
      <time className="dp-small-time" ref={time} data-time="">
        {digits}
        {period && <i>{period}</i>}
      </time>
      <div className="dp-sky">
        <Sky timer={timer} now={now} />
        <AnimatePresence custom={kept}>
          {mode === "ink" ? (
            <motion.div key="ink" className="dp-ink" variants={INK} initial="away" animate="here" exit="gone">
              {title && <em className={journal!.response ? "is-heading" : undefined}>{title}</em>}
              <Ink journal={journal!} onSave={() => void save()} />
            </motion.div>
          ) : (
            <motion.div key={mode} className="dp-prompt" initial={{ opacity: 0, y: "1.2rem" }} animate={{ opacity: 1, y: 0, transition: { duration: 1.4, delay: mode === "kept" ? 1.5 : 0.5, ease: CALM } }} exit={{ opacity: 0, transition: { duration: 0.5 } }}>
              {mode === "kept" ? (
                <>
                  <em>It’s written</em>
                  <span role="status">
                    <Soft>{sentWords(journal!.sent!)}</Soft>
                  </span>
                </>
              ) : (
                <>
                  {title && <em>{title}</em>}
                  <span>Write whatever it brings up.</span>
                </>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <div className="dp-foot">
        <AnimatePresence initial={false}>
          {mode !== "kept" && (
            <Fold key="left">
              <p className="dp-left" role="status">
                <Soft>{timerWords(timer, now)}</Soft>
              </p>
            </Fold>
          )}
          {done && habits && (
            <Fold key="streak" delay={kept ? 2.2 : 0.8}>
              <Kept data={habits} edit={edit} />
            </Fold>
          )}
          {journal?.problem && (
            <Fold key="problem">
              <p className="dp-problem" role="alert">
                {journal.problem}.
              </p>
            </Fold>
          )}
        </AnimatePresence>
        <div className="dp-row dp-controls">
          {mode === "ink" && (
            <button type="button" className="dp-go dp-go-light" title="Ctrl+Enter" disabled={journal!.words === 0 || journal!.busy} onClick={() => void save()}>
              Save to Day One
            </button>
          )}
          {mode === "ink" && info?.passage && (
            // Pressed with the mouse, it leaves the caret where it was.
            <button
              type="button"
              role="switch"
              aria-checked={journal!.response}
              className="dp-go dp-switch"
              title="Head this entry with the passage’s title and quote the passage at the end"
              disabled={journal!.busy}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => journal!.respond(!journal!.response)}
            >
              <span aria-hidden="true" />
              Passage Response
            </button>
          )}
          {mode === "kept" && journal!.sent!.state === "refused" && (
            <button type="button" className="dp-go" disabled={journal!.busy} onClick={journal!.retry}>
              Try again
            </button>
          )}
          {done && (
            <button type="button" className={`dp-go${mode === "ink" ? "" : " dp-go-light"}`} onClick={daily.leave}>
              Open the wall
            </button>
          )}
          {!done && (
            <button type="button" className="dp-go" onClick={daily.pause}>
              {timer.endsAt === null ? "Carry on" : "Pause"}
            </button>
          )}
          {(done || mode === "hand") && (
            <button type="button" className="dp-go" onClick={more}>
              {mode === "kept" ? "Write some more" : "5 more minutes"}
            </button>
          )}
          {journal && mode !== "kept" && (
            <button type="button" className="dp-go" onClick={() => setHand(!hand)}>
              {hand ? "Type it here" : "Write by hand"}
            </button>
          )}
          <button type="button" className="dp-go" onClick={() => daily.turn("page")}>
            Back to the passage
          </button>
        </div>
      </div>
    </div>
  );
}

function sentWords({ state, words, problem }: Sent): string {
  const count = wordCount(words);
  if (state === "there") return `${count}, in Day One`;
  if (state === "sending") return `${count}, on the way to Day One`;
  if (state === "waiting") return `${count}, safe on this PC until Day One can be reached`;
  return `Day One turned it down${problem ? ` (${problem})` : ""}. Your ${count} are still here`;
}

/* The sky. */

const ARC = "M80 400A420 340 0 0 1 920 400";
// A new length to the time sends the sun back along its arc, or to its end.
const GLIDE_MS = 2600;

function Sky({ timer, now }: { timer: Timer; now: number }) {
  const share = doneShare(timer, now);
  // Between looks the sun moves at an even pace. After a jump it glides.
  const [glide, setGlide] = useState({ share, to: share, until: 0 });
  if (glide.share !== share) setGlide(Math.abs(share - glide.share) > 0.02 ? { share, to: share, until: now + GLIDE_MS } : { ...glide, share });
  const gliding = now < glide.until;
  const at = gliding ? glide.to : share;
  const path = { offsetPath: `path("${ARC}")` };
  const sun = sunAt(at);
  const look = { "--share": at, "--x": `${sun.x}px`, "--height": sun.height, "--top": sun.top, "--bottom": sun.bottom, "--glow": sun.glow } as CSSProperties;
  return (
    <svg viewBox="0 0 1000 434" aria-hidden="true" className={gliding ? "is-gliding" : undefined} style={look}>
      <defs>
        <Light id="dp-air" peak={0.34} />
        <Light id="dp-corona" peak={0.6} tight={5} />
        <Light id="dp-low" peak={0.9} tight={3} />
        <Light id="dp-dusk" peak={0.3} cy={1} r={0.5} color="#ffc995" />
        <linearGradient id="dp-face" x2="0" y2="1">
          <stop offset=".1" stopColor="var(--top)" />
          <stop offset=".95" stopColor="var(--bottom)" />
        </linearGradient>
        <clipPath id="dp-above">
          <rect x="-1000" y="-1000" width="3000" height="1400" />
        </clipPath>
        {/* Light spills a little way over the edge of the land. */}
        <linearGradient id="dp-spill" gradientUnits="userSpaceOnUse" x1="0" y1="380" x2="0" y2="470">
          {falloff(1, 3).map(({ offset, opacity }) => (
            <stop key={offset} offset={offset} stopColor="#fff" stopOpacity={opacity} />
          ))}
        </linearGradient>
        <mask id="dp-haze" maskUnits="userSpaceOnUse" x="-1000" y="-1000" width="3000" height="1500">
          <rect x="-1000" y="-1000" width="3000" height="1500" fill="url(#dp-spill)" />
        </mask>
      </defs>
      <rect className="dp-dusk" x="-200" y="-360" width="1400" height="760" fill="url(#dp-dusk)" />
      <path className="dp-track" d={ARC} />
      <path className="dp-gone" d={ARC} pathLength="1" />
      <g mask="url(#dp-haze)">
        <g className="dp-sun" style={path}>
          <g className="dp-sun-in">
            <circle className="dp-air" r="210" fill="url(#dp-air)" />
            <circle className="dp-corona" r="62" fill="url(#dp-corona)" />
          </g>
        </g>
      </g>
      {/* The land hides whatever part of the sun is under the horizon. */}
      <g clipPath="url(#dp-above)">
        <g className="dp-sun" style={path}>
          <g className="dp-sun-in">
            <circle r="21" fill="url(#dp-face)" />
          </g>
        </g>
      </g>
      <line x1="0" y1="400" x2="1000" y2="400" />
      <ellipse className="dp-low" cy="400" rx="190" ry="2.2" fill="url(#dp-low)" />
    </svg>
  );
}

function Light({ id, peak, tight, color = "var(--glow)", cy = 0.5, r = 0.5 }: { id: string; peak: number; tight?: number; color?: string; cy?: number; r?: number }) {
  return (
    <radialGradient id={id} cy={cy} r={r}>
      {falloff(peak, tight).map(({ offset, opacity }) => (
        <stop key={offset} offset={offset} stopColor={color} stopOpacity={opacity} />
      ))}
    </radialGradient>
  );
}

/* The page to type on. The line being written stays at one height, the way
   paper moves through a typewriter, and what came before rises and fades. */

const LINE_AT = 0.46;

function Ink({ journal, onSave }: { journal: JournalApi; onSave: () => void }) {
  const { text } = journal;
  const well = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const mark = useRef<HTMLSpanElement>(null);
  const [caret, setCaret] = useState(text.length);
  const placed = useRef<number | null>(null);

  useEffect(() => {
    const box = field.current!;
    box.focus({ preventScroll: true });
    box.setSelectionRange(box.value.length, box.value.length);
  }, []);

  // A copy of the words under the field knows where the caret's line is, and
  // gives the field its height.
  useLayoutEffect(() => {
    const box = well.current!;
    const follow = (smooth: boolean) => {
      const top = Math.max(0, Math.round(mark.current!.offsetTop + mark.current!.offsetHeight / 2 - box.clientHeight * LINE_AT));
      if (top === placed.current) return;
      const first = placed.current === null;
      placed.current = top;
      box.scrollTo({ top, behavior: smooth && !first && !lessMotion() ? "smooth" : "instant" });
    };
    follow(true);
    const watch = new ResizeObserver(() => follow(false));
    watch.observe(box);
    return () => watch.disconnect();
  }, [text, caret]);

  return (
    <div className="dp-well" ref={well}>
      <div className="dp-paper">
        <span className={`dp-start${text ? " is-gone" : ""}`} aria-hidden="true">
          Write whatever it brings up
        </span>
        <div className="dp-copy" aria-hidden="true">
          {text.slice(0, caret)}
          <span ref={mark}>{"\u200b"}</span>
          {text.slice(caret)}
        </div>
        <textarea
          ref={field}
          value={text}
          readOnly={journal.busy}
          aria-label="Your journal page"
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => {
            setCaret(event.target.selectionEnd);
            journal.type(event.target.value);
          }}
          onSelect={(event) => setCaret(event.currentTarget.selectionEnd)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return;
            event.preventDefault();
            onSave();
          }}
        />
      </div>
    </div>
  );
}

// What the timer ticked as it ran out, and how long that has been going. A
// screen that has not entered the edit code cannot tick anything by itself,
// so there it is a button.
function Kept({ data, edit }: { data: HabitsData; edit: EditApi }) {
  const ticks = useTicks(data, edit);
  const habit = ticks.habits.find((each) => each.ticks === "timer");
  if (!habit || (!habit.done && (!ticks.able || (edit.unlocked && !ticks.problem)))) return ticks.dialog;
  return (
    <div className="dp-streak">
      {habit.done ? (
        <span>
          {habit.name}, {habit.streak > 1 ? `${dayCount(habit.streak)} and counting` : "day one"}
        </span>
      ) : (
        <button type="button" className="dp-go" onClick={() => ticks.tick(habit, true)}>
          Tick {habit.name}
        </button>
      )}
      <Dots habit={habit} today={data.day} count={14} />
      {ticks.problem && <p role="alert">{ticks.problem}</p>}
      {ticks.dialog}
    </div>
  );
}
