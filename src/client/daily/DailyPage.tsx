import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { dateOf, nightOf, recapLines, type Passage, type Recap, type Run } from "../../shared/daily.ts";
import type { DashboardConfig, Widget, WidgetStates } from "../../shared/schema.ts";
import { widgetId } from "../../shared/schema.ts";
import type { Place } from "../../shared/sun.ts";
import type { CalendarData, CalendarEvent } from "../../widgets/calendar/schema.ts";
import type { WeatherData } from "../../widgets/weather/location.ts";
import { pretend } from "../pretend.ts";
import type { EditApi } from "../useEdit.ts";
import { BookButton } from "./BookButton.tsx";
import { agendaOf, clockFormat, doneShare, isDone, outsideLines, timeOf, timeParts, timerWords } from "./rules.ts";
import type { DailyApi } from "./useDaily.ts";
import type { Act } from "./useOpening.ts";
import { Dots, Row } from "../../widgets/habits/parts.tsx";
import { habitsOn, useTicks } from "../../widgets/habits/useHabits.ts";
import type { HabitsData } from "../../widgets/habits/schema.ts";
import { bowOf, dayCount, planLine } from "../../widgets/habits/words.ts";
import "./daily.css";

// The daily page: the day's passage as a large page on the left, with the
// time, the calendar, the weather and the night beside it on the wallpaper,
// and the writing timer it turns into.

type Props = { daily: DailyApi; config: DashboardConfig; states: WidgetStates; place: Place | null; act: Act; edit: EditApi };

export function DailyLayer(props: Props) {
  const { stage } = props.daily;
  const here = props.act === "settled" || props.act === "over";
  // Before the page settles in, only the time shows, and only over the sky.
  const shown = stage === "page" ? (props.act === "dark" ? null : "page") : stage === "writing" && here ? "writing" : null;
  return (
    <AnimatePresence>
      {shown && (
        <motion.div key={shown} className="dp" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.6, ease: "easeOut" }}>
          {shown === "page" ? <Page {...props} here={here} /> : <Writing {...props} />}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

const TIMES = [5, 10, 15, 20];

function Page({ daily, config, states, place, here, edit }: Props & { here: boolean }) {
  const settings = config.daily!;
  const { info, timer } = daily;
  const now = useNow(timer ? 1000 : 5000);
  const widgets = config.pages[0]?.widgets ?? [];
  const hour12 = clockFormat(widgets);
  const [picked, setPicked] = useState(settings.minutes);
  const layer = useRef<HTMLDivElement>(null);

  // The keyboard lands on the page as it arrives, so Tab goes on from here.
  useEffect(() => {
    if (here && !document.querySelector("dialog[open]")) layer.current?.focus({ preventScroll: true });
  }, [here]);

  const { leave } = daily;
  useEffect(() => {
    if (!here) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && !document.querySelector("dialog[open]")) leave();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [here, leave]);

  const day = info?.day;
  const calendar = settings.calendar && day ? readCalendar(widgets, states) : null;
  const weather = settings.weather ? readWeather(widgets, states) : null;
  const outside = settings.weather ? outsideLines(weather, place, now, hour12) : [];
  const night = useNight(settings.overnight && widgets.some((w) => w.type === "arr" || w.type === "protect" || w.type === "homelab") ? day : undefined);

  const agenda = calendar && day && !calendar.waiting ? agendaOf(calendar.events, day, now, hour12) : null;
  const habits = habitsOn(widgets, states);
  const lines = night?.length ? recapLines(night, (at) => timeOf(Date.parse(at), hour12)) : [];
  const lists = useRef<HTMLDivElement>(null);
  useFitted(lists, JSON.stringify([agenda, outside, lines, habits?.habits.length, habits?.habits.map((habit) => habit.missed)]), 1, 0.76);

  return (
    <div className={`dp-page${here ? " is-here" : ""}`} ref={layer} tabIndex={-1} role="region" aria-label="Daily page">
      <div className="dp-grid">
        <PassageSheet key={info?.day ?? ""} daily={daily} edit={edit} here={here} />
        <aside className="dp-side">
          <BigClock now={now} hour12={hour12} here={here} />
          <div className="dp-lists" ref={lists}>
            {habits && <EveryDay data={habits} edit={edit} hour12={hour12} now={now} />}
            {agenda && <Today agenda={agenda} failed={calendar!.failed} />}
            {outside.length > 0 && (
              <Part order={6} title="Outside">
                {outside.map((line) => (
                  <p key={line}>{line}</p>
                ))}
              </Part>
            )}
            {night && (
              <Part order={7} title="Overnight">
                {lines.length === 0 ? <p>A quiet night.</p> : lines.map((line) => <p key={line}>{line}</p>)}
              </Part>
            )}
          </div>
          <div className="dp-acts dp-part" style={order(9)}>
            {!timer && (
              <div className="dp-row">
                <span className="dp-mins" role="group" aria-label="Minutes to write">
                  {[...new Set([...TIMES, settings.minutes])].sort((a, b) => a - b).map((minutes) => (
                    <button key={minutes} type="button" aria-pressed={minutes === picked} aria-label={`${minutes} minutes`} onClick={() => setPicked(minutes)}>
                      {minutes}
                    </button>
                  ))}
                </span>
                <span className="dp-hint" aria-hidden="true">
                  minutes to write
                </span>
              </div>
            )}
            <div className="dp-row">
              <button type="button" className="dp-go dp-go-light" onClick={() => (timer ? daily.turn("writing") : daily.write(picked))}>
                <HalfSun />
                {timer ? `Back to writing, ${timerWords(timer, now).toLowerCase()}` : `Write for ${picked} ${picked === 1 ? "minute" : "minutes"}`}
              </button>
              <button type="button" className="dp-go" onClick={leave}>
                Open the wall
              </button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

const order = (i: number) => ({ "--i": i }) as CSSProperties;

function Part({ order: i, title, children }: { order: number; title: string; children: ReactNode }) {
  return (
    <section className="dp-part dp-lines" style={order(i)}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

/* The passage. */

function PassageSheet({ daily, edit, here }: { daily: DailyApi; edit: EditApi; here: boolean }) {
  const { info } = daily;
  const sheet = useRef<HTMLElement>(null);
  useFitted(sheet, info?.passage, 1.02, 0.66);
  if (!info) return <div />;
  const { passage } = info;
  return (
    <article className="dp-sheet dp-part" style={order(0)} ref={sheet} aria-label="Today’s passage" tabIndex={here ? 0 : -1}>
      <div className="dp-passage">
        {passage ? (
          <PassageText passage={passage} />
        ) : (
          <>
            <h1 className="dp-part" style={order(1)}>
              {info.problem ? "No passage today" : "A page for each morning"}
            </h1>
            <div className="dp-body dp-part" style={order(2)}>
              <p>{info.problem ?? "Choose a book of daily readings, and its passage for the day waits here each morning. Marquee reads any EPUB with an entry under each date."}</p>
              <BookButton edit={edit} onBook={daily.refresh} label={info.problem ? "Choose another book" : "Choose a book"} />
            </div>
          </>
        )}
      </div>
    </article>
  );
}

function PassageText({ passage }: { passage: Passage }) {
  return (
    <>
      {passage.title && (
        <h1 className="dp-part" style={order(1)}>
          {passage.title}
        </h1>
      )}
      {passage.epigraph.length > 0 && (
        <blockquote className="dp-epigraph dp-part" style={order(2)}>
          {passage.epigraph.map((runs, i) => (
            <p key={i}>
              <Runs runs={runs} />
            </p>
          ))}
          {passage.source.length > 0 && (
            <cite>
              <Runs runs={passage.source} />
            </cite>
          )}
        </blockquote>
      )}
      <div className="dp-body">
        {passage.body.map((block, i) => (
          <p key={i} className={`dp-part${block.kind === "text" ? "" : ` dp-${block.kind}`}`} style={order(Math.min(3 + i, 7))}>
            <Runs runs={block.runs} />
          </p>
        ))}
      </div>
    </>
  );
}

const Runs = ({ runs }: { runs: readonly Run[] }) => runs.map((run, i) => (run.italic ? <em key={i}>{run.text}</em> : run.text));

// Steps the type inside a box down until the box holds all of it. What is too
// long even at the smallest scrolls. `content` is what the box shows.
function useFitted(ref: { current: HTMLElement | null }, content: unknown, most: number, least: number): void {
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box || !content) return;
    const fit = () => {
      let scale = most + 0.02;
      do box.style.setProperty("--fs", String((scale -= 0.02).toFixed(2)));
      while (scale > least && box.scrollHeight > box.clientHeight + 1);
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(box);
    // Sizes differ until the real typeface is in.
    let live = true;
    void document.fonts?.ready.then(() => live && fit());
    return () => {
      live = false;
      watch.disconnect();
    };
  }, [ref, content, most, least]);
}

/* The time. In the opening it holds the middle of the screen, then travels
   to the head of its column. */

function BigClock({ now, hour12, here }: { now: number; hour12: boolean; here: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const { digits, period } = timeParts(now, hour12);
  useLayoutEffect(() => {
    const clock = ref.current;
    if (!clock || here) return;
    // Laid out where it will end, so the way there is measured, not guessed.
    const aim = () => {
      const { offsetWidth: width, offsetHeight: height } = clock;
      const home = clock.offsetParent!.getBoundingClientRect();
      clock.style.setProperty("--dx", `${innerWidth / 2 - (home.left + clock.offsetLeft) - (width * SCALE) / 2}px`);
      clock.style.setProperty("--dy", `${innerHeight * 0.47 - (home.top + clock.offsetTop) - (height * SCALE) / 2}px`);
    };
    aim();
    const watch = new ResizeObserver(aim);
    watch.observe(document.documentElement);
    watch.observe(clock);
    return () => watch.disconnect();
  }, [here]);
  return (
    <div className="dp-clock" ref={ref}>
      <time dateTime={new Date(now).toISOString()}>
        {digits}
        {period && <i>{period}</i>}
      </time>
      <span>{new Date(now).toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}</span>
    </div>
  );
}

// How much larger the time stands in the middle; daily.css has it too.
const SCALE = 1.7;

/* What to do every day, ticked here or on the wall. */

function EveryDay({ data, edit, hour12, now }: { data: HabitsData; edit: EditApi; hour12: boolean; now: number }) {
  const ticks = useTicks(data, edit);
  const time = (iso: string) => timeOf(Date.parse(iso), hour12).replace(":00 ", " ");
  const going = ticks.habits.find((habit) => habit.outing && !habit.done);
  const missed = data.habits.filter((habit) => habit.missed);
  return (
    <Part order={4} title="Every day">
      <div className="dp-habits">
        {ticks.habits.map((habit) => (
          <Row key={habit.id} habit={habit} today={data.day} ticks={ticks} dots={0} />
        ))}
        {ticks.all ? <p className="hb-plan">{bowOf(data.day, ticks.habits.length)}</p> : going && <p className="hb-plan">{planLine(going, time, now, false)}</p>}
        {ticks.able && missed.length > 0 && (
          <div className="hb-mend">
            <span>Did it yesterday?</span>
            {missed.map((habit) => (
              <button key={habit.id} type="button" onClick={() => ticks.mend(habit)}>
                {habit.name}
              </button>
            ))}
          </div>
        )}
        {ticks.problem && <p role="alert">{ticks.problem}</p>}
        {ticks.dialog}
      </div>
    </Part>
  );
}

/* The day. */

type Calendar = { events: CalendarEvent[]; failed: boolean; waiting: boolean };

function Today({ agenda, failed }: { agenda: ReturnType<typeof agendaOf>; failed: boolean }) {
  return (
    <Part order={5} title="Today">
      {agenda.events.length > 0 && (
        <ul className="dp-events">
          {agenda.events.map((event) => (
            <li key={event.id} className={event.past ? "is-past" : undefined}>
              <span className="dp-when">{event.when}</span>
              <span>{event.title}</span>
            </li>
          ))}
        </ul>
      )}
      {agenda.more > 0 && <p>And {agenda.more} more.</p>}
      {failed ? <p>The calendar is not answering.</p> : agenda.events.length === 0 && <p>Nothing on.</p>}
    </Part>
  );
}

// Every calendar on the wall, together. Null when it has none.
function readCalendar(widgets: readonly Widget[], states: WidgetStates): Calendar | null {
  const found = widgets.flatMap((widget, i) => (widget.type === "calendar" && widget.show !== "off" ? [states[widgetId(0, i)]] : []));
  if (found.length === 0) return null;
  const data = found.flatMap((state) => (state?.data ? [state.data as CalendarData] : []));
  return {
    events: data.flatMap((each) => each.events),
    failed: found.some((state) => state?.status === "error") || data.some((each) => each.failed.length > 0),
    waiting: found.every((state) => state === undefined || state.status === "loading"),
  };
}

function readWeather(widgets: readonly Widget[], states: WidgetStates): WeatherData | null {
  for (const [i, widget] of widgets.entries()) {
    const data = states[widgetId(0, i)]?.data;
    if (data && (widget.type === "weather" || (widget.type === "clock" && widget.weather))) return data as WeatherData;
  }
  return null;
}

// The night before `day`, asked once as the page opens. Null until it answers.
function useNight(day: string | undefined): Recap[] | null {
  const [night, setNight] = useState<{ day: string; recap: Recap[] } | null>(null);
  useEffect(() => {
    if (!day) return;
    const { since, until } = nightOf(day, Date.now());
    if (until <= since) return;
    const stop = new AbortController();
    fetch(`/api/daily/overnight?since=${since}&until=${until}`, { signal: stop.signal })
      .then((response) => (response.ok ? (response.json() as Promise<Recap[]>) : null))
      .then((recap) => recap && setNight({ day, recap }))
      .catch(() => undefined);
    return () => stop.abort();
  }, [day]);
  return night && night.day === day ? night.recap : null;
}

/* Writing: the sun crosses the sky once in the time you gave yourself. */

const ARC = "M80 400A420 340 0 0 1 920 400";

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

function Writing({ daily, config, states, edit }: Props) {
  const { timer, info } = daily;
  const now = useNow(250, true);
  const hour12 = clockFormat(config.pages[0]?.widgets ?? []);
  if (!timer) return null;
  const done = isDone(timer, now);
  const habits = habitsOn(config.pages[0]?.widgets ?? [], states);
  const share = doneShare(timer, now);
  const angle = Math.PI * (1 - share);
  const x = 500 + 420 * Math.cos(angle);
  const y = 400 - 340 * Math.sin(angle);
  const { digits, period } = timeParts(pretend(now), hour12);
  return (
    <div className="dp-writing" role="region" aria-label="Writing">
      <time className="dp-small-time">
        {digits}
        {period && <i>{period}</i>}
      </time>
      <div className="dp-sky">
        <svg viewBox="0 0 1000 434" aria-hidden="true">
          <defs>
            <radialGradient id="dp-halo">
              <stop offset="0" stopColor="#ffe9bd" stopOpacity=".85" />
              <stop offset=".35" stopColor="#ffdca4" stopOpacity=".35" />
              <stop offset="1" stopColor="#ffdca4" stopOpacity="0" />
            </radialGradient>
          </defs>
          <path className="dp-track" d={ARC} />
          <path className="dp-gone" d={ARC} pathLength="1" strokeDasharray={`${share} 2`} />
          <line x1="0" y1="400" x2="1000" y2="400" />
          <circle cx={x} cy={y} r="90" fill="url(#dp-halo)" />
          <circle cx={x} cy={y} r="17" fill="#fbe6bf" />
        </svg>
        <div className="dp-prompt">
          {info?.passage?.title && <em>{info.passage.title}</em>}
          <span>Write whatever it brings up.</span>
        </div>
      </div>
      <p className="dp-left" role="status">
        {timerWords(timer, now)}
      </p>
      {done && habits && <Kept data={habits} edit={edit} />}
      <div className="dp-row">
        {done && (
          <button type="button" className="dp-go dp-go-light" onClick={daily.leave}>
            Open the wall
          </button>
        )}
        {!done && (
          <button type="button" className="dp-go" onClick={daily.pause}>
            {timer.endsAt === null ? "Carry on" : "Pause"}
          </button>
        )}
        <button type="button" className="dp-go" onClick={daily.more}>
          5 more minutes
        </button>
        <button type="button" className="dp-go" onClick={() => daily.turn("page")}>
          Back to the passage
        </button>
      </div>
    </div>
  );
}

/* On the wall: the button that offers the page, and the one that brings it back. */

export function DailyNote({ daily, raised }: { daily: DailyApi; raised: boolean }) {
  const day = daily.info?.day;
  return (
    <AnimatePresence>
      {daily.waiting && day && (
        <motion.div
          className={`dp-note${raised ? " is-raised" : ""}`}
          role="status"
          initial={{ opacity: 0, y: "6rem", x: "-50%" }}
          animate={{ opacity: 1, y: 0, x: "-50%", transition: { delay: 1.6, duration: 1.2, ease: CALM } }}
          exit={{ opacity: 0, y: "2rem", x: "-50%", transition: { duration: 0.35 } }}
        >
          <button type="button" onClick={daily.open}>
            <RisingSun />
            {dateOf(day).toLocaleDateString([], { weekday: "long" })}’s page is ready
          </button>
          <button type="button" className="dp-note-x" aria-label="Dismiss" title="Dismiss" onClick={daily.dismiss}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M7 7l10 10M17 7L7 17" />
            </svg>
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

const CALM = [0.22, 0.7, 0.2, 1] as const;

export function DailyButton({ daily, beside }: { daily: DailyApi; beside: boolean }) {
  if (!daily.on || daily.stage !== "wall") return null;
  return (
    <button type="button" className={`backdrop-next dp-button near${beside ? " is-beside" : ""}`} onClick={daily.open} aria-label="Today’s page" title="Today’s page">
      <HalfSun rays />
    </button>
  );
}

function HalfSun({ rays = false }: { rays?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={rays ? "M3 18h18M7 18a5 5 0 0 1 10 0M12 6v3M4.5 10.5l2 1.6M19.5 10.5l-2 1.6" : "M3 18h18M5 18a7 7 0 0 1 14 0"} />
    </svg>
  );
}

function RisingSun() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <defs>
        <clipPath id="dp-horizon">
          <rect width="24" height="17" />
        </clipPath>
      </defs>
      <g clipPath="url(#dp-horizon)">
        <circle className="dp-disc" cx="12" cy="16" r="5" />
      </g>
      <path d="M3 18.5h18" />
    </svg>
  );
}

function useNow(everyMs: number, real = false): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return real ? now : pretend(now);
}
