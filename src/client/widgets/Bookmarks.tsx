import type { WidgetOf } from "../../shared/schema.ts";

export function Bookmarks({ widget }: { widget: WidgetOf<"bookmarks"> }) {
  return (
    <div className="bookmarks">
      {widget.groups.map((group) => (
        <div className="bookmark-group" key={group.name}>
          <h3>{group.name}</h3>
          <ul>
            {group.links.map((link) => (
              <li key={link.url}>
                <a href={link.url} target="_blank" rel="noreferrer">
                  <span className="bookmark-abbr">{link.abbr ?? link.name.slice(0, 2)}</span>
                  <span className="bookmark-name">{link.name}</span>
                  <span className="bookmark-host">{new URL(link.url).host.replace(/^www\./, "")}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
