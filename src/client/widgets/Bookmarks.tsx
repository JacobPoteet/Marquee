import type { WidgetOf } from "../../shared/schema.ts";
import { FlapText } from "../board/Flap.tsx";

// Laid out like a departures listing: amber code, destination, and the host
// where a board would print the platform.
export function Bookmarks({ widget }: { widget: WidgetOf<"bookmarks"> }) {
  const nameCells = Math.min(18, Math.max(...widget.groups.flatMap((g) => g.links.map((l) => l.name.length))));
  // Each row's position on the whole board, so the spin-up ripples down the list.
  const firstRow = widget.groups.map((_, g) => widget.groups.slice(0, g).reduce((sum, prior) => sum + prior.links.length, 0));
  return (
    <div className="bookmarks">
      {widget.groups.map((group, g) => (
        <div className="bookmark-group" key={group.name}>
          <h3>{group.name}</h3>
          <ul>
            {group.links.map((link, i) => {
              const offset = (firstRow[g]! + i) * 3;
              return (
                <li key={link.url}>
                  <a href={link.url} target="_blank" rel="noreferrer">
                    <FlapText text={link.abbr ?? link.name.slice(0, 2)} cells={3} className="flap-code" offset={offset} />
                    <FlapText text={link.name} cells={nameCells} className="flap-name" offset={offset + 3} />
                    <span className="bookmark-host">{new URL(link.url).host.replace(/^www\./, "")}</span>
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
