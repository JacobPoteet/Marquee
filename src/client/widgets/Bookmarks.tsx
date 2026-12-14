import type { WidgetOf } from "../../shared/schema.ts";

type Link = WidgetOf<"bookmarks">["groups"][number]["links"][number];

// A handful of bookmarks reads best as one flat run of chips. Past four, and
// with more than one group, they sit in a column per group under its name.
export function Bookmarks({ widget }: { widget: WidgetOf<"bookmarks"> }) {
  const links = widget.groups.flatMap((group) => group.links);
  const grouped = links.length > 4 && widget.groups.length > 1;

  if (!grouped) {
    return (
      <div className="bookmarks">
        {links.map((link) => (
          <Bookmark key={link.url} link={link} />
        ))}
      </div>
    );
  }

  return (
    <div className="bookmarks bookmarks-grouped">
      {widget.groups.map((group) => (
        <div className="bookmark-group" key={group.name}>
          <h3>{group.name}</h3>
          {group.links.map((link) => (
            <Bookmark key={link.url} link={link} />
          ))}
        </div>
      ))}
    </div>
  );
}

function Bookmark({ link }: { link: Link }) {
  const host = new URL(link.url).host.replace(/^www\./, "");
  return (
    <a className="bookmark" href={link.url} target="_blank" rel="noreferrer">
      <span className="bookmark-mark" aria-hidden="true">
        {(link.abbr ?? link.name.slice(0, 3)).toUpperCase()}
      </span>
      <span className="bookmark-text">
        <span className="bookmark-name">{link.name}</span>
        <span className="bookmark-host">{host}</span>
      </span>
    </a>
  );
}
