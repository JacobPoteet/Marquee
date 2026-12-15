import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import type { Widget } from "../schemas.ts";
import type { ViewProps } from "../views.ts";
import { engineName, match, placesOn, searchUrl } from "./match.ts";

// The event the wall sends when someone starts typing with nothing focused:
// a search tile takes the key; with none, the wall opens a floating box.
export const TYPE_TO_SEARCH = "marquee:search";

export function Search({ widget, widgets }: ViewProps<"search">) {
  return (
    <div className={`search search-${widget.size}`}>
      <SearchBox widgets={widgets} engine={widget.engine} engineLabel={engineName(widget.engine, widget.engine_name)} newTab={widget.new_tab} listen />
    </div>
  );
}

type BoxProps = {
  widgets: readonly Widget[];
  engine: string;
  engineLabel: string;
  newTab: boolean;
  // Take keys typed anywhere on the wall.
  listen?: boolean;
  initial?: string;
  autoFocus?: boolean;
  onDone?: () => void;
};

// Bookmarks and services that match come first; the last choice searches
// the web. Enter opens the highlighted one, the top match by default.
export function SearchBox({ widgets, engine, engineLabel, newTab, listen, initial = "", autoFocus, onDone }: BoxProps) {
  const [query, setQuery] = useState(initial);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const places = useMemo(() => placesOn(widgets), [widgets]);
  const found = useMemo(() => match(places, query), [places, query]);
  const choices = query.trim() ? [...found.map((p) => ({ label: p.name, hint: p.kind, url: p.url })), { label: `Search ${engineLabel} for “${query.trim()}”`, hint: "", url: searchUrl(engine, query) }] : [];
  const current = Math.min(active, Math.max(0, choices.length - 1));
  const open = choices.length > 0;
  // Tiles clip what overflows them, so the list draws over the whole page,
  // pinned under the box, and follows it when the window moves.
  const [box, setBox] = useState<DOMRect | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => setBox(input.current?.getBoundingClientRect() ?? null);
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!listen) return;
    const take = (event: Event) => {
      event.preventDefault();
      // Draw the first key before focusing, so a fast second key lands
      // after it rather than replacing it.
      flushSync(() => {
        setQuery((event as CustomEvent<string>).detail);
        setActive(0);
      });
      input.current?.focus();
    };
    window.addEventListener(TYPE_TO_SEARCH, take);
    return () => window.removeEventListener(TYPE_TO_SEARCH, take);
  }, [listen]);

  const go = (url: string) => {
    if (newTab) window.open(url, "_blank", "noopener,noreferrer");
    else window.location.assign(url);
    setQuery("");
    setActive(0);
    input.current?.blur();
    onDone?.();
  };

  return (
    <div className="search-box">
      <input
        ref={input}
        className="search-input"
        type="search"
        role="combobox"
        aria-expanded={choices.length > 0}
        aria-controls={listId}
        aria-activedescendant={choices.length ? `${listId}-${current}` : undefined}
        aria-label={`Search bookmarks, services and ${engineLabel}`}
        placeholder={`Search ${engineLabel}, or type a bookmark`}
        autoComplete="off"
        spellCheck={false}
        autoFocus={autoFocus}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && choices.length) {
            e.preventDefault();
            setActive((current + 1) % choices.length);
          } else if (e.key === "ArrowUp" && choices.length) {
            e.preventDefault();
            setActive((current - 1 + choices.length) % choices.length);
          } else if (e.key === "Enter" && choices.length) {
            e.preventDefault();
            go(choices[current]!.url);
          } else if (e.key === "Escape") {
            setQuery("");
            input.current?.blur();
            onDone?.();
          }
        }}
        onBlur={() => onDone && setTimeout(onDone, 150)}
      />
      {open &&
        box &&
        createPortal(
          <ul className="search-choices" id={listId} role="listbox" style={{ top: box.bottom + 8, left: box.left, width: box.width }}>
            {choices.map((choice, i) => (
              <li
                key={choice.url + choice.label}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === current}
                className={`search-choice${i === current ? " is-active" : ""}${choice.hint ? "" : " is-web"}`}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  go(choice.url);
                }}
              >
                <span className="search-choice-label">{choice.label}</span>
                {choice.hint && <span className="search-choice-hint">{choice.hint}</span>}
              </li>
            ))}
          </ul>,
          document.body,
        )}
    </div>
  );
}

// A key that starts typing: one printable character, no shortcut, and not
// already in a field or an open dialog.
export function startsSearch(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return false;
  if (event.key.length !== 1 || event.key === " ") return false;
  const target = event.target as HTMLElement | null;
  if (target?.closest("input, textarea, select, [contenteditable=''], [contenteditable='true'], dialog")) return false;
  return !document.querySelector("dialog[open]");
}
