import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode, type RefObject } from "react";
import { animate, AnimatePresence, motion, type Variants } from "motion/react";
import type { DashboardConfig, WidgetStates } from "../../shared/schema.ts";
import { wordCount, type Sent } from "../../shared/journal.ts";
import type { Change } from "../../shared/proof.ts";
import type { HabitsData } from "../../widgets/habits/schema.ts";
import { habitsOn, useTicks } from "../../widgets/habits/useHabits.ts";
import { dayCount } from "../../widgets/habits/words.ts";
import type { EditApi } from "../useEdit.ts";
import { CALM, lessMotion, Soft, useQuiet } from "./calm.tsx";
import { countsUp, doneShare, isPaused, MEND_LEAD, mendGap, timerWords, type Timer } from "./rules.ts";
import type { DailyApi } from "./useDaily.ts";
import { Trouble } from "./Trouble.tsx";
import { falloff, sunAt } from "./sun.ts";
import type { JournalApi } from "./useJournal.ts";
import { useNow } from "./useNow.ts";

// Saved words lift off toward the sun; put away for a pen, they only fade.
const INK: Variants = {
  away: { opacity: 0 },
  here: { opacity: 1, transition: { duration: 1.4, delay: 0.7 } },
  gone: (kept: boolean) => (kept ? { opacity: 0, y: "-3.5rem", filter: "blur(6px)", transition: { duration: 1.9, ease: "easeInOut" } } : { opacity: 0, transition: { duration: 0.6 } }),
};

// The writing screen: the day's title under a sun that crosses the sky once in
// the time you gave yourself. It is for paper as it stands. With a Day One
// journal set, the first key turns it into a page to type on, and so does
// choosing to answer the passage, which is often settled while reading it.
//
// It stays bare. Each moment has at most one button in words, whatever else
// can be done is an icon, and all of it goes while someone writes. The one
// exception is a page Claude could not check, which is a choice between two.
//
// A misspelled word is underlined as soon as the next one begins, by the
// browser's own dictionary on this PC, so spelling can be learned by mending
// it. The Windows app offers the right words on a right click (main.ts).
//
// With `daily.proofread` on, Save first has Claude read the page. Light passes
// down the words meanwhile, and each correction lands where it belongs before
// the page lifts off. When Claude cannot, because it is signed out, say, the
// page is saved as typed and waits up to an hour, to be checked again or sent
// as it is.

type Props = { daily: DailyApi; config: DashboardConfig; states: WidgetStates; edit: EditApi; journal: JournalApi | null };

export function Writing({ daily, config, states, edit, journal }: Props) {
  const { timer, info } = daily;
  const now = useNow(250, true);
  // Pressed Save, and the answer is on its way.
  const [saving, setSaving] = useState(false);
  const done = timer !== null && timer.rung;
  const typed = journal !== null && journal.text !== "";
  // With a page on the screen the end of the time brings nothing back: the
  // words may be only resting.
  const quiet = useQuiet(done && !typed);
  const kept = journal !== null && journal.sent !== null && !typed && (saving || timer?.saved === true);
  const mode = kept ? "kept" : typed || journal?.response ? "ink" : "blank";

  const more = () => {
    setSaving(false);
    daily.more();
  };
  const held = kept && journal.sent!.state === "held";
  const unread = kept ? journal.sent!.unread : null;
  const recheck = async () => {
    // Said first, as in `save`. The time stays as it is: nobody writes more.
    setSaving(true);
    await journal!.recheck();
  };
  const reopen = async (typed?: string) => {
    if (await journal!.reopen(typed)) more();
  };
  // Someone who starts to type means to write, wherever the focus is. Just
  // after a save they were not done, so it goes on with that page. Once the
  // page has gone to Day One, it begins the next.
  const again = useRef<(key: string) => void>(() => undefined);
  useEffect(() => {
    again.current = (key) => {
      if (!kept) return document.querySelector<HTMLTextAreaElement>(".dp-paper textarea")?.focus({ preventScroll: true });
      if (held) return void reopen(key);
      journal.type(key);
      more();
    };
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const into = event.target as Element;
      // A space presses the button it is on, and begins nothing. Between two
      // words of a page saved too soon it is one more thing typed.
      const stray = event.key === " " && (into.closest("button") || !document.querySelector(".dp-reopen"));
      if (event.key.length !== 1 || stray || event.ctrlKey || event.metaKey || event.altKey) return;
      if (into.closest("textarea, input, dialog") || document.querySelector("dialog[open]")) return;
      // The first letter of a new page has no field to land in yet.
      if (!document.querySelector(".dp-paper textarea")) event.preventDefault();
      again.current(event.key);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  if (!timer) return null;

  const habits = habitsOn(config.pages[0]?.widgets ?? [], states);
  const title = info?.passage?.title;

  const save = async () => {
    if (!journal || journal.busy || journal.words === 0) return;
    // Said first, so the page never shows empty between saving and saved.
    setSaving(true);
    if (await journal.save()) daily.wrote();
    else setSaving(false);
  };
  // A press on the empty sky is no reason to lose the caret.
  const onPress = (event: MouseEvent) => {
    if (!(event.target as Element).closest("textarea, a, dialog")) event.preventDefault();
  };

  const proof = journal?.proof ?? null;
  type Next = { key: string; words: string; title?: string; go: () => void; off: boolean; or?: { words: string; title: string; go: () => void } };
  const next: Next | null = proof
    ? null
    : typed && !kept
      ? { key: "save", words: "Save", title: "Save to Day One (Ctrl+Enter)", go: () => void save(), off: journal!.words === 0 || journal!.busy }
      : kept && journal.sent!.state === "refused"
        ? { key: "again", words: "Try again", go: journal.retry, off: journal.busy }
        : held && unread
          ? { key: "check", words: "Check again", title: "Have Claude check the page now", go: () => void recheck(), off: journal.busy, or: { words: "Send as is", title: "Send it to Day One now, as you typed it", go: journal.sendNow } }
          : done || countsUp(timer)
            ? { key: "wall", words: "Open the wall", go: daily.leave, off: false }
            : null;

  return (
    <div className={`dp-writing is-${mode}${done ? " is-done" : ""}${quiet ? " is-quiet" : ""}${proof ? " is-proofing" : ""}`} role="region" aria-label="Writing" onMouseDown={onPress}>
      <div className="dp-veil" />
      <button type="button" className="dp-icon dp-back" data-escape aria-label="Back to the passage" onClick={() => daily.turn("page")}>
        <Icon d="M19 12H5M11 6l-6 6 6 6" />
      </button>
      <div className="dp-sky">
        <Sky timer={timer} now={now} />
        <AnimatePresence custom={kept}>
          {kept ? (
            <motion.div key="kept" className="dp-prompt" initial={{ opacity: 0, y: "1.2rem" }} animate={{ opacity: 1, y: 0, transition: { duration: 1.4, delay: 1.5, ease: CALM } }} exit={{ opacity: 0, transition: { duration: 0.5 } }}>
              <em>It’s written</em>
              <div className="dp-sent">
                <span role="status">
                  <Soft>{sentWords(journal.sent!)}</Soft>
                </span>
                {held && (
                  <button type="button" className="dp-icon dp-reopen" aria-label="Keep writing this page" title="Keep writing" onClick={() => void reopen()}>
                    <Icon d="M4.500 19.500l1-4.200L16.200 4.600a1.700 1.700 0 0 1 2.400 0l.8.8a1.700 1.700 0 0 1 0 2.400L8.700 18.500zM14.300 6.500l3.200 3.200" />
                  </button>
                )}
              </div>
            </motion.div>
          ) : (
            <motion.div key="ink" className="dp-ink" variants={INK} initial="away" animate="here" exit="gone">
              <div className="dp-title">
                {title && <em className={journal?.response ? "is-heading" : undefined}>{title}</em>}
                {/* With the time up and nothing begun, it was a page for a pen. */}
                {journal && title && (mode === "ink" || !done) && (
                  <span className="dp-tail">
                    <Response journal={journal} />
                  </span>
                )}
              </div>
              {journal && <Ink journal={journal} onSave={() => void save()} />}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <div className="dp-foot">
        {!kept && <Time timer={timer} now={now} done={done} onPause={daily.pause} onMore={more} />}
        <div className="dp-word">{journal?.problem ? <p role="alert">{journal.problem}.</p> : unread ? <p role="status"><Trouble words={held ? unread : `Saved as you typed it. ${unread}`} /></p> : done && !typed && habits && <Kept data={habits} edit={edit} />}</div>
        <div className="dp-next">
          <AnimatePresence mode="wait" initial={false}>
            {next && (
              <motion.div key={next.key} className="dp-row" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: 0.9 } }} exit={{ opacity: 0, transition: { duration: 0.4 } }}>
                <button type="button" className="dp-go dp-go-light" title={next.title} disabled={next.off} onClick={next.go}>
                  {next.words}
                </button>
                {next.or && (
                  <button type="button" className="dp-go" title={next.or.title} disabled={next.off} onClick={next.or.go}>
                    {next.or.words}
                  </button>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d={d} />
  </svg>
);

// The time left, which is also what pauses it. Once it is up, a press goes on
// and the time counts up from there.
function Time({ timer, now, done, onPause, onMore }: { timer: Timer; now: number; done: boolean; onPause: () => void; onMore: () => void }) {
  const paused = isPaused(timer);
  const words = paused ? "Paused" : timerWords(timer, now);
  const does = done ? "Keep going" : paused ? "Carry on" : "Pause";
  return (
    <button type="button" className={`dp-time${done ? " is-past-time" : ""}`} aria-label={`${words}. ${does}`} onClick={done ? onMore : onPause}>
      <Soft>{words}</Soft>
      <span className="dp-does">{done ? does : <Icon d={paused ? "M8 5.5v13l10.5-6.5z" : "M9 6v12M15 6v12"} />}</span>
    </button>
  );
}

// Makes this entry an answer to the passage. It sits by the title, since the
// title is what it adds, and gives its name to whoever points at it. Pressed
// before the first word it opens the page, ready to type on.
function Response({ journal }: { journal: JournalApi }) {
  const press = () => {
    journal.respond(!journal.response);
    if (journal.text === "" && !journal.response) document.querySelector<HTMLTextAreaElement>(".dp-paper textarea")?.focus({ preventScroll: true });
  };
  return (
    <button type="button" role="switch" aria-checked={journal.response} aria-label="Passage Response: head this entry with the title and quote the passage at the end" className="dp-icon dp-response" disabled={journal.busy} onClick={press}>
      <Icon d="M10 7.5c-3 .6-4.5 2.5-4.5 5.5v3.5H10V12.5H7.200M18.5 7.5c-3 .6-4.5 2.5-4.5 5.5v3.5h4.5V12.5h-2.800" />
      <span aria-hidden="true">Passage Response</span>
    </button>
  );
}

function sentWords({ state, words, problem, unread }: Sent): string {
  const count = wordCount(words);
  if (state === "held" && unread) return `${count}, not checked yet. They wait here for up to an hour`;
  if (state === "there") return `${count}, in Day One`;
  if (state === "held" || state === "sending") return `${count}, on the way to Day One`;
  if (state === "waiting") return problem ? `${count}, safe on this PC. ${problem}` : `${count}, safe on this PC until Day One can be reached`;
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
  const { proof } = journal;
  const [caret, setCaret] = useState(text.length);
  // Where the page is moving to, null before it has been placed at all.
  const travel = useRef<{ to: number | null; run: ReturnType<typeof animate> | null }>({ to: null, run: null });

  useEffect(() => {
    const box = field.current!;
    box.focus({ preventScroll: true });
    box.setSelectionRange(box.value.length, box.value.length);
  }, []);

  // A copy of the words under the field knows where the caret's line is, and
  // gives the field its height. The page moves a frame at a time, since every
  // key stops a smooth scroll of the browser's own, and someone typing steadily
  // would write on down to the horizon.
  const follow = useCallback((smooth: boolean) => {
    const box = well.current!;
    const top = Math.max(0, Math.round(mark.current!.offsetTop + mark.current!.offsetHeight / 2 - box.clientHeight * LINE_AT));
    const { to, run } = travel.current;
    if (smooth && run && to === top) return;
    run?.stop();
    travel.current = { to: top, run: null };
    const move = (at: number): void => {
      box.scrollTo({ top: at, behavior: "instant" });
    };
    if (to === null || !smooth || lessMotion()) return move(top);
    if (Math.abs(top - box.scrollTop) < 1) return;
    travel.current.run = animate(box.scrollTop, top, { duration: 0.4, ease: "easeOut", onUpdate: move, onComplete: () => (travel.current.run = null) });
  }, []);
  useLayoutEffect(() => {
    follow(true);
  }, [follow, text, caret]);
  useLayoutEffect(() => {
    const watch = new ResizeObserver(() => follow(false));
    watch.observe(well.current!);
    return () => {
      watch.disconnect();
      travel.current.run?.stop();
    };
  }, [follow]);

  return (
    <div className="dp-well" ref={well}>
      <div className="dp-paper">
        <div className="dp-copy" aria-hidden="true">
          {text.slice(0, caret)}
          <span ref={mark}>{"\u200b"}</span>
          {text.slice(caret)}
        </div>
        {proof && (proof.changes ? <Mending text={text} changes={proof.changes} well={well} /> : <div className="dp-reading" aria-hidden="true">{text}</div>)}
        <textarea
          ref={field}
          value={text}
          readOnly={journal.busy}
          aria-label="Your journal page"
          spellCheck
          autoComplete="off"
          onChange={(event) => {
            setCaret(event.target.selectionEnd);
            journal.type(event.target.value);
          }}
          onSelect={(event) => setCaret(event.currentTarget.selectionEnd)}
          className={proof?.changes ? "is-under" : undefined}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return;
            event.preventDefault();
            onSave();
          }}
        />
      </div>
      <span role="status" className="sr-only">
        {proof && (proof.changes ? "Correcting your page" : "Checking the spelling and grammar")}
      </span>
    </div>
  );
}

// The page with each correction landing in turn, from the top. It lies over
// the field, word for word in the same places, until the page is saved.
function Mending({ text, changes, well }: { text: string; changes: Change[]; well: RefObject<HTMLDivElement | null> }) {
  const page = useRef<HTMLDivElement>(null);
  const gap = mendGap(changes.length);
  useLayoutEffect(() => {
    const box = well.current!;
    const fixes = [...page.current!.querySelectorAll<HTMLElement>(".dp-fix")];
    // The line opens or closes around the new word rather than jumping to it.
    const widths = fixes.map((fix) => [...fix.children].map((each) => `${each.getBoundingClientRect().width}px`));
    const moves = fixes.map((fix, i) => fix.animate({ width: widths[i]! }, { delay: MEND_LEAD + gap * i, duration: lessMotion() ? 1 : 620, easing: "cubic-bezier(0.45, 0, 0.2, 1)", fill: "both" }));
    // A page longer than the screen moves along with them.
    const middle = box.getBoundingClientRect().top + box.clientHeight * LINE_AT;
    const tops = fixes.map((fix) => Math.max(0, Math.min(box.scrollHeight - box.clientHeight, box.scrollTop + fix.getBoundingClientRect().top + fix.offsetHeight / 2 - middle)));
    const far = tops.some((top) => Math.abs(top - box.scrollTop) > box.clientHeight * 0.3);
    const total = MEND_LEAD + gap * (fixes.length - 1);
    const travel = far
      ? animate(box.scrollTop, [box.scrollTop, ...tops], { duration: total / 1000, times: [0, ...tops.map((_, i) => (MEND_LEAD + gap * i) / total)], ease: ["easeInOut", ...tops.slice(1).map(() => "linear" as const)], onUpdate: (top) => box.scrollTo({ top, behavior: "instant" }) })
      : null;
    return () => {
      for (const move of moves) move.cancel();
      travel?.stop();
    };
  }, [changes, gap, well]);
  const parts: ReactNode[] = [];
  let done = 0;
  changes.forEach(({ at, from, to }, i) => {
    parts.push(
      text.slice(done, at),
      <span key={at} className="dp-fix" style={{ "--at": `${MEND_LEAD + gap * i}ms` } as CSSProperties}>
        <span>{from}</span>
        <span>{to}</span>
      </span>,
    );
    done = at + from.length;
  });
  return (
    <div className="dp-mending" aria-hidden="true" ref={page}>
      {parts}
      {text.slice(done)}
    </div>
  );
}

// What the writing ticked. A screen that has not entered the edit code cannot
// tick anything by itself, so there it is a button.
function Kept({ data, edit }: { data: HabitsData; edit: EditApi }) {
  const ticks = useTicks(data, edit);
  const habit = ticks.habits.find((each) => each.ticks === "timer");
  if (!habit || (!habit.done && (!ticks.able || (edit.unlocked && !ticks.problem)))) return ticks.dialog;
  return (
    <>
      {habit.done ? (
        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: 1.4, delay: 1 } }}>
          {habit.name}, {habit.streak > 1 ? `${dayCount(habit.streak)} and counting` : "day one"}
        </motion.p>
      ) : (
        <button type="button" className="dp-link" onClick={() => ticks.tick(habit, true)}>
          Tick {habit.name}
        </button>
      )}
      {ticks.problem && <p role="alert">{ticks.problem}</p>}
      {ticks.dialog}
    </>
  );
}
