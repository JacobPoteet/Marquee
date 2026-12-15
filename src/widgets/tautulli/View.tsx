import { useState } from "react";
import { widgetId } from "../../shared/schema.ts";
import type { ViewProps } from "../views.ts";
import type { TautulliData } from "./schema.ts";
import { ScrollText } from "../ScrollText.tsx";
import { motion } from "motion/react";
import { arrive, Fill, pressRow } from "../press.tsx";

// "3 streaming" beside the tile's name while anyone watches.
export function TautulliSummary({ state }: ViewProps<"tautulli">) {
  const data = state?.data as TautulliData | undefined;
  if (!data || data.streams.length === 0) return null;
  return <span className="plex-summary">{data.streams.length} streaming</span>;
}

// Nobody watching: "Nothing playing" and what is ready. Someone watching:
// a row per stream with its poster, who is watching, how it reaches them and
// how far in they are. A transcode shows in clay, since it is the one that
// costs the server.
export function Tautulli({ widget, state, page, index }: ViewProps<"tautulli">) {
  const data = state?.data as TautulliData | undefined;
  if (!data) return null;
  const href = widget.link ?? widget.url;

  if (data.streams.length === 0) {
    return (
      <a className="plex-idle" href={href} target="_blank" rel="noreferrer">
        <span className="plex-idle-head">Nothing playing</span>
        {data.library && <span className="plex-idle-sub">{ready(data.library)}</span>}
      </a>
    );
  }

  const posters = widget.size !== "small";
  const room = widget.size === "small" ? 1 : widget.size === "wide" ? 2 : data.streams.length;
  const shown = data.streams.slice(0, room);
  const more = data.streams.length - shown.length;
  const asset = (name: string) => `/api/widgets/${widgetId(page, index)}/assets/${name}`;

  return (
    <div className={`plex plex-${widget.size}`}>
      <ul className="plex-streams">
        {shown.map((stream) => (
          <li key={stream.id}>
            <motion.a {...arrive} whileHover={pressRow.whileHover} whileTap={pressRow.whileTap} className={`plex-stream${stream.paused ? " is-paused" : ""}`} href={href} target="_blank" rel="noreferrer">
              {posters && <Poster src={stream.poster ? asset(stream.poster) : undefined} square={stream.square} />}
              <span className="plex-stream-text">
                <ScrollText className="plex-stream-title">{stream.title}</ScrollText>
                <span className="plex-stream-sub">
                  <ScrollText className="plex-who">{[stream.detail, stream.user, stream.paused && "paused"].filter(Boolean).join(", ")},</ScrollText>
                  <span className={`plex-mode${stream.mode === "Transcode" ? " is-transcode" : ""}`}>{stream.mode}</span>
                </span>
                <span className="plex-progress" role="progressbar" aria-valuenow={Math.round(stream.progress * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={`${stream.title} progress`}>
                  <Fill share={stream.progress} />
                </span>
              </span>
            </motion.a>
          </li>
        ))}
      </ul>
      {more > 0 && <span className="plex-more">and {more} more</span>}
    </div>
  );
}

// "523 movies and 147 shows ready".
function ready({ movies, shows }: { movies: number; shows: number }): string {
  const parts = [movies > 0 && `${movies.toLocaleString()} ${movies === 1 ? "movie" : "movies"}`, shows > 0 && `${shows.toLocaleString()} ${shows === 1 ? "show" : "shows"}`].filter(Boolean);
  return parts.length ? `${parts.join(" and ")} ready` : "The library is empty";
}

function Poster({ src, square }: { src: string | undefined; square?: boolean }) {
  const [failed, setFailed] = useState(false);
  const className = square ? "plex-poster plex-poster-square" : "plex-poster";
  if (!src || failed) return <span className={className} aria-hidden="true" />;
  return <img className={className} src={src} alt="" onError={() => setFailed(true)} />;
}


