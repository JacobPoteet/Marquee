import { useEffect, useState, type ReactNode } from "react";
import type { ViewProps } from "../views.ts";
import { featured, type Featured } from "./featured.ts";
import type { NewsData, Story } from "./schema.ts";
import { ScrollText } from "../ScrollText.tsx";
import { useCrawl } from "../useCrawl.ts";

// The top story with its first sentence while it is new, then headlines with
// their source and age. Or one scrolling line of headlines.
export function News({ widget, state }: ViewProps<"news">) {
  const now = useNow(30_000);
  const data = state?.data as NewsData | undefined;
  if (!data) return null;
  if (data.stories.length === 0) {
    return <p className="news-empty">No stories in the last {widget.max_age} hours</p>;
  }
  const lead = featured(widget, data, now);
  if (widget.view === "crawl" || widget.view === "ticker") return <Crawl stories={data.stories} lead={lead} now={now} />;

  const top = lead?.story ?? null;
  const rest = data.stories.filter((_, i) => i !== lead?.index);
  const showTop = top && widget.size !== "small";
  const rows = widget.size === "small" ? data.stories.slice(0, 1) : rest;

  return (
    <div className={`news news-${widget.size}`}>
      {showTop && (
        <a className="news-top" href={top.link ?? undefined} target="_blank" rel="noreferrer">
          <span className="news-top-head">
            <span className={`news-top-label${lead!.kind === "breaking" ? " is-breaking" : ""}`}>{lead!.kind === "breaking" ? "Breaking" : "Top story"}</span>
            <span className="news-meta">
              {meta(top, now)}, leaves in {left(lead!.until - now)}
            </span>
          </span>
          <span className="news-top-title">{top.title}</span>
          {top.summary && <span className="news-top-summary">{top.summary}</span>}
        </a>
      )}
      <ul className="news-rows">
        {rows.map((story) => (
          <li key={`${story.source}-${story.published}-${story.title}`}>
            <a className="news-row" href={story.link ?? undefined} target="_blank" rel="noreferrer" title={story.summary || undefined}>
              <span className="news-title">{story.title}</span>
              <ScrollText className="news-meta">{meta(story, now)}</ScrollText>
            </a>
          </li>
        ))}
      </ul>
      {data.failed.length > 0 && widget.size !== "small" && (
        <span className="news-failed" title={data.failed.map((f) => `${f.name}: ${f.error}`).join("\n")}>
          {data.failed.map((f) => f.name).join(", ")} not answering
        </span>
      )}
    </div>
  );
}

// Headlines in one line that scrolls; drawn twice so the loop has no seam.
function Crawl({ stories, lead, now }: { stories: Story[]; lead: Featured | null; now: number }) {
  const items = stories.slice(0, 15).map((story) => (
    <a key={`${story.source}-${story.published}-${story.title}`} className="news-crawl-item" href={story.link ?? undefined} target="_blank" rel="noreferrer">
      <span className="news-crawl-title">{story.title}</span>
      <span className="news-meta">{meta(story, now)}</span>
    </a>
  ));
  // A top or breaking story takes the whole line while it lasts, held still,
  // so only one thing on the line ever moves. The headlines crawl again
  // once it ages out.
  return (
    <div className="news-crawl-wrap">
      {lead ? (
        <a className="news-pinned" href={lead.story.link ?? undefined} target="_blank" rel="noreferrer">
          <span className={`news-top-label${lead.kind === "breaking" ? " is-breaking" : ""}`}>{lead.kind === "breaking" ? "Breaking" : "Top story"}</span>
          <ScrollText className="news-crawl-title news-pinned-title">{lead.story.title}</ScrollText>
          <span className="news-meta">{meta(lead.story, now)}</span>
        </a>
      ) : (
        <Track items={items} />
      )}
    </div>
  );
}

function Track({ items }: { items: ReactNode[] }) {
  const crawl = useCrawl<HTMLDivElement>();
  return (
    <div className="news-crawl" aria-label="Headlines">
      <div ref={crawl.ref} className="news-crawl-track" style={crawl.style}>
        <span className="news-crawl-run">{items}</span>
        <span className="news-crawl-run" aria-hidden="true">
          {items}
        </span>
      </div>
    </div>
  );
}

// "Associated Press, 12 min ago, also on NPR".
function meta(story: Story, now: number): string {
  const also = story.also.length ? `, also on ${story.also.join(" and ")}` : "";
  return `${story.source}, ${age(Date.parse(story.published), now)}${also}`;
}

export function age(then: number, now: number): string {
  const minutes = Math.round((now - then) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours} h ago` : `${Math.round(hours / 24)} d ago`;
}

// "3 min" or "2 h" until the top story gives its slot back.
function left(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  return minutes < 60 ? `${minutes} min` : `${Math.round(minutes / 60)} h`;
}

export function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
