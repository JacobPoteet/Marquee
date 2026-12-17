import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import type { WidgetOf } from "../schemas.ts";
import type { EditorProps, ViewProps } from "../views.ts";
import type { BookmarkOp, EditApi } from "../../client/useEdit.ts";
import { ScrollText } from "../ScrollText.tsx";
import { useFit } from "../useFit.ts";
import { motion } from "motion/react";
import { press } from "../press.tsx";
import { Sheet } from "../EditSheet.tsx";

type Group = WidgetOf<"bookmarks">["groups"][number];
type Link = Group["links"][number];
type Place = { group: string; index: number };

// A handful of bookmarks reads best as one flat run of chips. Past four, and
// with more than one group, they sit in a column per group under its name.
// The widget menu edits them (BookmarksEditor below).
export function Bookmarks({ widget }: ViewProps<"bookmarks">) {
  const links = widget.groups.flatMap((group) => group.links);
  const grouped = widget.groups.length > 1 && links.length > 4;
  const fit = useFit<HTMLDivElement>();
  return grouped ? (
    <div className="bookmarks bookmarks-grouped" ref={fit}>
      {widget.groups.map((group) => (
        <div className="bookmark-group" key={group.name}>
          <h3>{group.name}</h3>
          {group.links.map((link) => (
            <Bookmark key={link.url} link={link} />
          ))}
        </div>
      ))}
    </div>
  ) : (
    <div className="bookmarks" ref={fit}>
      {links.map((link) => (
        <Bookmark key={link.url} link={link} />
      ))}
    </div>
  );
}

function Bookmark({ link }: { link: Link }) {
  return (
    <motion.a {...press} className="bookmark" href={link.url} rel="noreferrer">
      <Mark link={link} />
      <span className="bookmark-text">
        <ScrollText className="bookmark-name">{link.name}</ScrollText>
        <ScrollText className="bookmark-host">{link.host ?? hostOf(link.url)}</ScrollText>
      </span>
    </motion.a>
  );
}

// The bookmarks as the widget menu edits them: a list per group, dragged
// within or between groups, renamed by clicking the name, removed with x and
// put back with Undo. Every change lands in dashboard.yaml.
export function BookmarksEditor({ widget, page, index, edit, onClose }: EditorProps<"bookmarks">) {
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  // The bookmark being dragged, read by the drop that follows the drag at once.
  const dragged = useRef<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean; undo?: () => void } | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (op: BookmarkOp, done?: string, undo?: () => void) => {
    setBusy(true);
    const error = await edit.send(page, index, op);
    setBusy(false);
    if (error) setMessage({ text: error, error: true });
    else setMessage(done ? { text: done, undo } : null);
    return error;
  };

  const placeOf = (url: string): Place | null => {
    for (const group of widget.groups) {
      const at = group.links.findIndex((link) => link.url === url);
      if (at >= 0) return { group: group.name, index: at };
    }
    return null;
  };

  const remove = (link: Link) => {
    const place = placeOf(link.url);
    if (!place) return;
    void run({ op: "remove", url: link.url }, `Removed ${link.name}`, () => {
      void run({ op: "add", group: place.group, index: place.index, link: { name: link.name, url: link.url, ...(link.abbr ? { abbr: link.abbr } : {}), ...(link.host ? { host: link.host } : {}), ...(link.icon ? { icon: link.icon } : {}) } });
    });
  };

  // Dropping on a row puts the bookmark before it; on a group's empty space, last in it.
  const drop = (target: Place) => {
    const url = dragged.current;
    dragged.current = null;
    setDragging(null);
    setOver(null);
    const from = url ? placeOf(url) : null;
    if (!url || !from) return;
    let at = target.index;
    if (from.group === target.group && from.index < at) at -= 1;
    if (from.group === target.group && from.index === at) return;
    void run({ op: "move", url, group: target.group, index: at });
  };

  return (
    <>
      <Sheet label="Edit bookmarks" onClose={onClose}>
        <div className="sheet-body">
          <h2 className="sheet-title">Bookmarks</h2>
          <p className="sheet-text">Drag to reorder or to move a bookmark to another group. Click a name to rename it.</p>
          <div className="bm-groups">
            {widget.groups.map((group) => (
              <section key={group.name} className="bm-group" aria-label={group.name}>
                {widget.groups.length > 1 && <h3 className="wm-label">{group.name}</h3>}
                <ul
                  className="ticker-list bm-list"
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    if (event.target === event.currentTarget) drop({ group: group.name, index: group.links.length });
                  }}
                >
                  {group.links.map((link, i) => (
                    <li
                      key={link.url}
                      className={`ticker-row${dragging === link.url ? " is-dragging" : ""}${over === link.url && dragging !== link.url ? " is-over" : ""}`}
                      draggable={renaming !== link.url}
                      onDragStart={(event: DragEvent) => {
                        event.dataTransfer.effectAllowed = "move";
                        event.dataTransfer.setData("text/plain", link.url);
                        dragged.current = link.url;
                        setDragging(link.url);
                      }}
                      onDragEnd={() => {
                        dragged.current = null;
                        setDragging(null);
                        setOver(null);
                      }}
                      onDragOver={(event) => {
                        event.preventDefault();
                        setOver(link.url);
                      }}
                      onDrop={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        drop({ group: group.name, index: i });
                      }}
                    >
                      <span className="bookmark-handle" aria-hidden="true">
                        ⋮⋮
                      </span>
                      <Mark link={link} />
                      {renaming === link.url ? (
                        <input
                          className="bookmark-rename"
                          defaultValue={link.name}
                          autoFocus
                          aria-label={`New name for ${link.name}`}
                          onBlur={(event) => {
                            const name = event.currentTarget.value.trim();
                            setRenaming(null);
                            if (name && name !== link.name) void run({ op: "rename", url: link.url, name });
                          }}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") event.currentTarget.blur();
                            if (event.key === "Escape") {
                              event.preventDefault();
                              setRenaming(null);
                            }
                          }}
                        />
                      ) : (
                        <button type="button" className="bookmark-name bookmark-name-button" onClick={() => setRenaming(link.url)} title="Rename">
                          {link.name}
                        </button>
                      )}
                      <span className="ticker-name bm-host">{link.host ?? hostOf(link.url)}</span>
                      <button type="button" className="bookmark-remove" disabled={busy} onClick={() => remove(link)} aria-label={`Remove ${link.name}`}>
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
          {message && (
            <p className={message.error ? "sheet-error" : "sheet-text bm-message"} role="status">
              {message.text}
              {message.undo && (
                <button type="button" className="pill" disabled={busy} onClick={message.undo}>
                  Undo
                </button>
              )}
            </p>
          )}
          <div className="sheet-actions">
            <button type="button" className="pill" onClick={() => setAdding(true)}>
              Add a bookmark
            </button>
            <button type="button" className="pill pill-dark" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      </Sheet>
      {adding && (
        <AddDialog
          groups={widget.groups.map((group) => group.name)}
          preview={edit.preview}
          onClose={() => setAdding(false)}
          onAdd={async (group, link) => {
            const error = await run({ op: "add", group, link }, `Added ${link.name}`);
            if (!error) setAdding(false);
            return error;
          }}
        />
      )}
    </>
  );
}

// The site's own icon, through Marquee's server (or the `icon` set on the
// link), and its initials only when the site has none that loads.
function Mark({ link }: { link: Link }) {
  const [broken, setBroken] = useState(false);
  const letters = (link.abbr ?? link.name.slice(0, 3)).toUpperCase();
  const src = link.icon ?? `/api/favicon?url=${encodeURIComponent(link.url)}`;
  return (
    <span className={`bookmark-mark${broken ? "" : " bookmark-mark-icon"}`} aria-hidden="true">
      {broken ? letters : <img src={src} alt="" onError={() => setBroken(true)} />}
    </span>
  );
}

function hostOf(url: string): string {
  return new URL(url).host.replace(/^www\./, "");
}

type AddProps = {
  groups: string[];
  preview: EditApi["preview"];
  onAdd: (group: string, link: { name: string; url: string; icon?: string }) => Promise<string | null>;
  onClose: () => void;
};

function AddDialog({ groups, preview, onAdd, onClose }: AddProps) {
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [named, setNamed] = useState(false);
  const [icon, setIcon] = useState<string | undefined>();
  const [group, setGroup] = useState(groups[0] ?? "Bookmarks");
  const [newGroup, setNewGroup] = useState<string | null>(groups.length === 0 ? "Bookmarks" : null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Look the page up a moment after the address stops changing.
  const address = normalise(url);
  useEffect(() => {
    if (!address) return;
    let live = true;
    const id = setTimeout(() => {
      void preview(address).then((found) => {
        if (!live || !found) return;
        setIcon(found.icon);
        if (!named) setName(found.name);
      });
    }, 400);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [address, named, preview]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!address) return setError("Paste a web address, such as https://example.com");
    const target = (newGroup ?? group).trim();
    if (!target) return setError("Name the new group");
    setBusy(true);
    const problem = await onAdd(target, { name: name.trim() || hostOf(address), url: address, ...(icon ? { icon } : {}) });
    setBusy(false);
    if (problem) setError(problem);
  };

  return (
    <Sheet label="Add a bookmark" onClose={onClose}>
      <form className="sheet-body" onSubmit={submit}>
        <h2 className="sheet-title">Add a bookmark</h2>
        <input className="field" type="text" inputMode="url" autoComplete="off" spellCheck={false} placeholder="https://" value={url} autoFocus aria-label="Web address" onChange={(event) => setUrl(event.target.value)} />
        {address && (
          <div className="preview">
            <Mark link={{ name: name || hostOf(address), url: address, ...(icon ? { icon } : {}) }} />
            <span className="bookmark-text">
              <input
                className="preview-name"
                value={name}
                placeholder={hostOf(address)}
                aria-label="Name"
                onChange={(event) => {
                  setName(event.target.value);
                  setNamed(true);
                }}
              />
              <span className="bookmark-host">{hostOf(address)}</span>
            </span>
          </div>
        )}
        <div className="choices" role="radiogroup" aria-label="Group">
          {groups.map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={newGroup === null && group === option}
              className={`pill${newGroup === null && group === option ? " pill-dark" : ""}`}
              onClick={() => {
                setGroup(option);
                setNewGroup(null);
              }}
            >
              {option}
            </button>
          ))}
          {newGroup === null ? (
            <button type="button" className="pill pill-dashed" onClick={() => setNewGroup("")}>
              New group
            </button>
          ) : (
            <input className="field field-small" value={newGroup} placeholder="Group name" aria-label="New group name" onChange={(event) => setNewGroup(event.target.value)} />
          )}
        </div>
        {error && <p className="sheet-error">{error}</p>}
        <div className="sheet-actions">
          <button type="button" className="pill" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="pill pill-dark" disabled={busy || !address}>
            Add bookmark
          </button>
        </div>
      </form>
    </Sheet>
  );
}

// "monarchmoney.com" and "https://monarchmoney.com" both become a full address.
function normalise(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    return url.hostname.includes(".") ? url.toString() : null;
  } catch {
    return null;
  }
}
