import { motion } from "motion/react";
import { useEffect, useState, type CSSProperties } from "react";
import type { ViewProps } from "../views.ts";
import type { EditApi } from "../../client/useEdit.ts";
import type { GithubData, Pull, PullState } from "./schema.ts";
import { useUnlock } from "../EditSheet.tsx";
import { Num } from "../Num.tsx";
import { Fill, press } from "../press.tsx";

const STATES: Record<PullState, { words: string; tone: string }> = {
  failed: { words: "Checks failed", tone: "gh-bad" },
  blocked: { words: "Needs changes", tone: "gh-bad" },
  ready: { words: "Ready to merge", tone: "gh-good" },
  running: { words: "Checks running", tone: "gh-note" },
  draft: { words: "Draft", tone: "gh-note" },
};

// How many rows fit in place of the map.
const ROWS = { small: 0, wide: 3, tall: 4, large: 5 } as const;
// A tall tile is narrow, so its map shows fewer weeks.
const TALL_WEEKS = 7;
// How long a row says why a merge failed, in ms.
const PROBLEM_MS = 10_000;

// What is open, beside the tile's name on the tiles with room for it.
export function GithubSummary({ widget, state }: ViewProps<"github">) {
  const data = state?.data;
  if (!data || widget.size === "small" || widget.size === "tall") return null;
  const open = data.pulls.length;
  const words = open > 0 ? `${open} open pull ${plural(open, "request")}` : data.older > 0 ? `${data.older} old pull ${plural(data.older, "request")} open` : "No open pull requests";
  return <span className="gh-summary">{words}</span>;
}

// The streak, what merged this week and a map of the last months. An open
// pull request or a broken build takes the map's place, since it is the part
// that asks for something.
export function Github({ widget, state, edit }: ViewProps<"github">) {
  const data = state?.data;
  if (!data) return null;
  const { size } = widget;
  const busy = data.pulls.length + data.broken.length > 0;

  if (size === "small") {
    return (
      <a className="gh gh-small" href={data.url} rel="noreferrer">
        <Streak data={data} note={busy ? <Waiting data={data} /> : <Today data={data} />} />
      </a>
    );
  }
  if (size === "wide") {
    return (
      <div className="gh gh-wide">
        {busy ? (
          <List data={data} rows={ROWS.wide} id={widget.id} edit={edit} />
        ) : (
          <a className="gh-figures" href={data.url} rel="noreferrer">
            <Streak data={data} note={<Today data={data} />} />
            <Merged data={data} />
          </a>
        )}
      </div>
    );
  }
  return (
    <div className={`gh gh-${size}`}>
      <a className="gh-figures" href={data.url} rel="noreferrer">
        <Streak data={data} note={<Today data={data} />} />
        {size === "large" && (
          <span className="gh-figure">
            <span className="gh-number is-second">
              <Num value={data.merged.total} />
            </span>
            <span className="gh-words">
              <span>merged this week</span>
              <span className="gh-note">{busiest(data)}</span>
            </span>
          </span>
        )}
      </a>
      {busy ? <List data={data} rows={ROWS[size]} id={widget.id} edit={edit} /> : <Map days={size === "tall" ? lastWeeks(data.days, TALL_WEEKS) : data.days} until={data.until} />}
      <span className="gh-foot">
        {size === "tall" ? (
          <span>
            <b>{data.merged.total}</b> merged this week
          </span>
        ) : (
          <>
            <span>
              <b>{data.year.toLocaleString()}</b> this year
            </span>
            <span>
              Best streak <b>{days(data.best)}</b>
            </span>
            {data.release && (
              <span>
                {data.release.repo} <b>{data.release.tag}</b>
              </span>
            )}
          </>
        )}
      </span>
    </div>
  );
}

function Streak({ data, note }: { data: GithubData; note: React.ReactNode }) {
  return (
    <span className="gh-figure">
      <span className="gh-number">
        <Num value={data.streak} />
      </span>
      <span className="gh-words">
        <span>day streak</span>
        {note}
      </span>
    </span>
  );
}

// A streak with nothing added today is the one worth a colour: it ends at
// midnight.
function Today({ data }: { data: GithubData }) {
  if (data.today > 0) return <span className="gh-good">{data.today.toLocaleString()} today</span>;
  return <span className={data.streak > 0 ? "gh-bad" : "gh-note"}>Nothing yet today</span>;
}

// The most pressing thing in a few words, for a tile with no room to list.
function Waiting({ data }: { data: GithubData }) {
  const failing = data.broken.length + data.pulls.filter((pull) => pull.state === "failed").length;
  if (failing > 0) return <span className="gh-bad">{failing} failing</span>;
  return <span className="gh-note">{data.pulls.length} open</span>;
}

function Merged({ data }: { data: GithubData }) {
  const { repos, others, total } = data.merged;
  if (total === 0) return <span className="gh-note">Nothing merged this week</span>;
  const rows = others > 0 ? [...repos, { name: "Others", count: others }] : repos;
  const max = Math.max(...rows.map((row) => row.count));
  return (
    <span className="gh-repos">
      <span className="gh-note">{total.toLocaleString()} merged this week</span>
      {rows.map((row, i) => (
        <span key={row.name} className="gh-repo">
          <span title={row.name}>{row.name}</span>
          <span className="gh-repo-bar">
            <Fill share={row.count / max} delay={i * 0.05} />
          </span>
          <span className="gh-repo-count">{row.count}</span>
        </span>
      ))}
    </span>
  );
}

function List({ data, rows, id, edit }: { data: GithubData; rows: number; id: string; edit: EditApi }) {
  const all = [
    ...data.broken.map((b) => ({ url: b.url, repo: b.repo, title: "main branch", words: "Build failed", tone: "gh-bad", ready: false })),
    ...data.pulls.map((pull) => ({ url: pull.url, repo: pull.repo, title: pull.title, ...STATES[pull.state], ready: pull.state === "ready" })),
  ];
  // The last row goes to the count when they do not all fit.
  const shown = all.length > rows ? all.slice(0, rows - 1) : all;
  return (
    <ul className="gh-list">
      {shown.map((row) => (
        <li key={row.url}>
          {row.ready && edit.enabled ? (
            <ReadyRow pull={row} merge={() => edit.sendAct(id, row.url)} edit={edit} />
          ) : (
            <a className="gh-row" href={row.url} rel="noreferrer" title={row.title}>
              <span className="gh-row-name">
                <b>{row.repo}</b> {row.title}
              </span>
              <span className={row.tone}>{row.words}</span>
            </a>
          )}
        </li>
      ))}
      {shown.length < all.length && <li className="gh-more">{all.length - shown.length} more</li>}
    </ul>
  );
}

// A pull request ready to merge. Its name opens it, and under the mouse its
// state turns into the button that merges it. A failure takes the name's
// place for a while, since the row has room for one line.
function ReadyRow({ pull, merge, edit }: { pull: Pick<Pull, "repo" | "title" | "url">; merge: () => Promise<string | null>; edit: EditApi }) {
  const [stage, setStage] = useState<"ready" | "merging" | "merged">("ready");
  const [problem, setProblem] = useState<string | null>(null);
  const { gated, dialog } = useUnlock(edit);
  useEffect(() => {
    if (!problem) return;
    const timer = setTimeout(() => setProblem(null), PROBLEM_MS);
    return () => clearTimeout(timer);
  }, [problem]);

  const start = async () => {
    setProblem(null);
    setStage("merging");
    const error = await merge();
    setProblem(error);
    // The row goes once the next check no longer lists it.
    setStage(error ? "ready" : "merged");
  };

  return (
    <div className="gh-row">
      <a className="gh-row-name" href={pull.url} rel="noreferrer" title={problem ?? pull.title}>
        {problem ? (
          <span className="gh-bad" role="alert">
            {problem}
          </span>
        ) : (
          <>
            <b>{pull.repo}</b> {pull.title}
          </>
        )}
      </a>
      {stage === "ready" ? (
        <span className="gh-ready">
          <span className="gh-good">{STATES.ready.words}</span>
          <motion.button type="button" className="gh-merge" aria-label={`Squash and merge ${pull.title}`} onClick={() => gated(() => void start())} {...press}>
            Squash and merge
          </motion.button>
        </span>
      ) : (
        <span className={stage === "merged" ? "gh-good" : "gh-note"}>{stage === "merged" ? "Merged" : "Merging"}</span>
      )}
      {dialog}
    </div>
  );
}

function Map({ days: counts, until }: { days: number[]; until: string }) {
  const [year, month, date] = until.split("-").map(Number) as [number, number, number];
  const weeks = Math.ceil(counts.length / 7);
  return (
    <span className="gh-map" role="img" aria-label={`Contributions per day over the last ${weeks} weeks`}>
      <span className="gh-days" style={{ "--weeks": weeks } as CSSProperties}>
        {counts.map((count, i) => {
          const day = new Date(year, month - 1, date - (counts.length - 1 - i));
          return <span key={i} style={{ opacity: shade(count) }} title={`${day.toLocaleDateString([], { month: "short", day: "numeric" })}: ${count}`} />;
        })}
      </span>
    </span>
  );
}

// Fixed steps rather than a share of the busiest day, so one huge day does
// not wash out the rest.
const shade = (count: number) => (count === 0 ? 0.08 : count < 5 ? 0.28 : count < 20 ? 0.48 : count < 50 ? 0.7 : 0.95);

// The end of the map, still starting on a Sunday.
const lastWeeks = (counts: number[], weeks: number) => counts.slice(-((weeks - 1) * 7 + (counts.length % 7 || 7)));

const plural = (n: number, word: string) => (n === 1 ? word : `${word}s`);
const days = (n: number) => `${n} ${plural(n, "day")}`;

function busiest({ merged }: GithubData): string {
  const top = merged.repos[0];
  if (!top) return "Nothing yet";
  return top.count === merged.total ? `All in ${top.name}` : `${top.count} of them in ${top.name}`;
}
