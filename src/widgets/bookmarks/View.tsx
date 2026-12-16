import { useCallback, useEffect, useRef, useState, type DragEvent, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { WidgetOf } from "../schemas.ts";
import type { BookmarkOp, EditApi } from "../../client/useEdit.ts";
import { ScrollText } from "../ScrollText.tsx";
import { useFit } from "../useFit.ts";
import { motion } from "motion/react";
import { press } from "../press.tsx";

type Group = WidgetOf<"bookmarks">["groups"][number];
type Link = Group["links"][number];
type Place = { group: string; index: number };
type Props = { widget: WidgetOf<"bookmarks">; title: string; page: number; index: number; edit: EditApi };

// A handful of bookmarks reads best as one flat run of chips. Past four, and
// with more than one group, they sit in a column per group under its name.
// With an edit code set, bookmarks can be added, renamed, dragged and removed
// here, and every change lands in dashboard.yaml.
export function Bookmarks({ widget, title, page, index, edit }: Props) {
  const [editing, setEditing] = useState(false);
  const [dialog, setDialog] = useState<null | "unlock" | "add">(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; undo?: () => void } | null>(null);
  const pending = useRef<(() => void) | null>(null);

  const links = widget.groups.flatMap((group) => group.links);
  const grouped = widget.groups.length > 1 && (links.length > 4 || editing);
  const fit = useFit<HTMLDivElement>();

  // Runs an action once this browser is unlocked, asking for the code first if needed.
  const gated = useCallback(
    (action: () => void) => {
      if (!edit.enabled) return;
      if (edit.unlocked) return action();
      pending.current = action;
      setDialog("unlock");
    },
    [edit.enabled, edit.unlocked],
  );

  const run = async (op: BookmarkOp, done?: string, undo?: () => void) => {
    const error = await edit.send(page, index, op);
    if (error) setMessage({ text: error });
    else if (done) setMessage({ text: done, undo });
    return error;
  };

  // The message pill clears itself after 10 seconds.
  useEffect(() => {
    if (!message) return;
    const id = setTimeout(() => setMessage(null), 10_000);
    return () => clearTimeout(id);
  }, [message]);

  // B anywhere on the wall opens Add, unless you are typing in a field.
  useEffect(() => {
    if (!edit.enabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "b" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (target instanceof Element && target.closest("input, textarea, [contenteditable], dialog")) return;
      event.preventDefault();
      gated(() => setDialog("add"));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [edit.enabled, gated]);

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
      setMessage(null);
      void run({ op: "add", group: place.group, index: place.index, link: { name: link.name, url: link.url, ...(link.abbr ? { abbr: link.abbr } : {}), ...(link.host ? { host: link.host } : {}), ...(link.icon ? { icon: link.icon } : {}) } });
    });
  };

  const drop = (target: Place) => {
    const url = dragging;
    setDragging(null);
    const from = url ? placeOf(url) : null;
    if (!url || !from) return;
    let at = target.index;
    if (from.group === target.group && from.index < at) at -= 1;
    if (from.group === target.group && from.index === at) return;
    void run({ op: "move", url, group: target.group, index: at });
  };

  const chip = (link: Link, place: Place) =>
    editing ? (
      <EditableBookmark
        key={link.url}
        link={link}
        renaming={renaming === link.url}
        onRename={() => setRenaming(link.url)}
        onRenamed={(name) => {
          setRenaming(null);
          if (name && name !== link.name) void run({ op: "rename", url: link.url, name });
        }}
        onRemove={() => remove(link)}
        onDragStart={() => setDragging(link.url)}
        onDrop={() => drop(place)}
      />
    ) : (
      <Bookmark key={link.url} link={link} onContextMenu={edit.enabled ? () => gated(() => setEditing(true)) : undefined} />
    );


  return (
    <>
      <div className="tile-head">
        <h2 className="tile-title">
          {edit.enabled ? (
            <button type="button" className="tile-title-button" onClick={() => gated(() => setEditing((on) => !on))} title="Edit bookmarks">
              {title}
            </button>
          ) : (
            title
          )}
        </h2>
        {edit.enabled && (
          <span className={`tile-actions${editing ? "" : " near"}`}>
            {!editing && (
              <button type="button" className="pill" onClick={() => gated(() => setEditing(true))}>
                Edit
              </button>
            )}
            <button type="button" className="pill" onClick={() => gated(() => setDialog("add"))}>
              + Add
            </button>
            {editing && (
              <button type="button" className="pill pill-dark" onClick={() => setEditing(false)}>
                Done
              </button>
            )}
          </span>
        )}
      </div>

      {grouped ? (
        <div className="bookmarks bookmarks-grouped" ref={fit}>
          {widget.groups.map((group) => (
            <div
              className="bookmark-group"
              key={group.name}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                if (event.target === event.currentTarget) drop({ group: group.name, index: group.links.length });
              }}
            >
              <h3>{group.name}</h3>
              {group.links.map((link, i) => chip(link, { group: group.name, index: i }))}
            </div>
          ))}
        </div>
      ) : (
        <div className="bookmarks" ref={fit}>
          {widget.groups.flatMap((group) => group.links.map((link, i) => chip(link, { group: group.name, index: i })))}
        </div>
      )}

      {dialog === "unlock" && (
        <UnlockDialog
          unlock={edit.unlock}
          onClose={(unlocked) => {
            setDialog(null);
            const action = pending.current;
            pending.current = null;
            if (unlocked && action) action();
          }}
        />
      )}
      {dialog === "add" && (
        <AddDialog
          groups={widget.groups.map((group) => group.name)}
          preview={edit.preview}
          onClose={() => setDialog(null)}
          onAdd={async (group, link) => {
            const error = await run({ op: "add", group, link });
            if (!error) setDialog(null);
            return error;
          }}
        />
      )}
      {/* Portalled: a tile's backdrop blur would otherwise pin the pill inside it. */}
      {message &&
        createPortal(
          <p className="notice notice-message" role="status">
            {message.text}
            {message.undo && (
              <button type="button" className="pill pill-dark" onClick={message.undo}>
                Undo
              </button>
            )}
          </p>,
          document.body,
        )}
    </>
  );
}

function Bookmark({ link, onContextMenu }: { link: Link; onContextMenu?: () => void }) {
  return (
    <motion.a
      {...press}
      className="bookmark"
      href={link.url}
      target="_blank"
      rel="noreferrer"
      onContextMenu={
        onContextMenu &&
        ((event) => {
          event.preventDefault();
          onContextMenu();
        })
      }
    >
      <Mark link={link} />
      <span className="bookmark-text">
        <ScrollText className="bookmark-name">{link.name}</ScrollText>
        <ScrollText className="bookmark-host">{link.host ?? hostOf(link.url)}</ScrollText>
      </span>
    </motion.a>
  );
}

type EditableProps = {
  link: Link;
  renaming: boolean;
  onRename: () => void;
  onRenamed: (name: string | null) => void;
  onRemove: () => void;
  onDragStart: () => void;
  onDrop: () => void;
};

function EditableBookmark({ link, renaming, onRename, onRenamed, onRemove, onDragStart, onDrop }: EditableProps) {
  return (
    <div
      className="bookmark bookmark-editing"
      draggable={!renaming}
      onDragStart={(event: DragEvent) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", link.url);
        onDragStart();
      }}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onDrop();
      }}
    >
      <span className="bookmark-handle" aria-hidden="true">
        ⋮⋮
      </span>
      <Mark link={link} />
      {renaming ? (
        <input
          className="bookmark-rename"
          defaultValue={link.name}
          autoFocus
          aria-label={`New name for ${link.name}`}
          onBlur={(event) => onRenamed(event.currentTarget.value.trim() || null)}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
            if (event.key === "Escape") onRenamed(null);
          }}
        />
      ) : (
        <button type="button" className="bookmark-name bookmark-name-button" onClick={onRename} title="Rename">
          {link.name}
        </button>
      )}
      <button type="button" className="bookmark-remove" onClick={onRemove} aria-label={`Remove ${link.name}`}>
        ×
      </button>
    </div>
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

function Sheet({ children, onClose, label }: { children: ReactNode; onClose: () => void; label: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-label={label}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {children}
    </dialog>
  );
}

function UnlockDialog({ unlock, onClose }: { unlock: EditApi["unlock"]; onClose: (unlocked: boolean) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    const problem = await unlock(String(form.get("code") ?? ""), form.get("remember") === "on");
    setBusy(false);
    if (problem) setError(problem);
    else onClose(true);
  };
  return (
    <Sheet label="Enter the edit code" onClose={() => onClose(false)}>
      <form className="sheet-body" onSubmit={submit}>
        <h2 className="sheet-title">Enter the edit code</h2>
        <p className="sheet-text">Anyone can view this wall. Changing it takes the code set as MARQUEE_EDIT_CODE in .env.</p>
        <input className="field" name="code" type="password" autoComplete="off" autoFocus aria-label="Edit code" />
        <label className="check">
          <input type="checkbox" name="remember" defaultChecked />
          Remember this browser
        </label>
        {error && <p className="sheet-error">{error}</p>}
        <div className="sheet-actions">
          <button type="button" className="pill" onClick={() => onClose(false)}>
            Cancel
          </button>
          <button type="submit" className="pill pill-dark" disabled={busy}>
            Unlock editing
          </button>
        </div>
      </form>
    </Sheet>
  );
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
        <input className="field" type="url" inputMode="url" placeholder="https://" value={url} autoFocus aria-label="Web address" onChange={(event) => setUrl(event.target.value)} />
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
