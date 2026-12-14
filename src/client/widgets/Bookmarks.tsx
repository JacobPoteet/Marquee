import { ArrowUpRight } from "lucide-react";
import type { WidgetOf } from "../../shared/schema.ts";

export function Bookmarks({ widget }: { widget: WidgetOf<"bookmarks"> }) {
  return (
    <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
      {widget.groups.map((group) => (
        <div key={group.name} className="flex flex-col gap-2">
          <h3 className="px-2 text-xs font-medium text-muted-foreground">{group.name}</h3>
          <ul className="flex flex-col gap-1">
            {group.links.map((link) => (
              <li key={link.url}>
                <a
                  href={link.url}
                  target="_blank"
                  rel="noreferrer"
                  className="group flex items-center gap-3 rounded-lg p-2 transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-md border bg-secondary text-xs font-semibold">
                    {link.abbr ?? link.name.slice(0, 2)}
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-sm font-medium">{link.name}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {new URL(link.url).host.replace(/^www\./, "")}
                    </span>
                  </span>
                  <ArrowUpRight className="ml-auto size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
