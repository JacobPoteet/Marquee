import { useEffect, useRef, useState, type ComponentType, type FormEvent, type KeyboardEvent } from "react";
import { widgetId, type Widget, type WidgetStates } from "../shared/schema.ts";
import type { Field, ShowMode, WidgetFields } from "../shared/fields.ts";
import { views, type EditorProps } from "../widgets/views.ts";
import { EDIT_TILE, Sheet, useUnlock } from "../widgets/EditSheet.tsx";
import type { EditApi } from "./useEdit.ts";

// The widget menu: every widget on the page, switched always, standby or
// off, dragged into the order the wall packs them in, and each one's
// settings. It sits beside the wallpaper button, behind the edit code, and
// every change lands in dashboard.yaml.

type Props = {
  widgets: readonly Widget[];
  states: WidgetStates;
  // Tiles the wall is not showing now: off, standing by, or out of room.
  hidden: ReadonlySet<number>;
  edit: EditApi;
};

export function WidgetMenuButton(props: Props) {
  const [open, setOpen] = useState(false);
  const { gated, dialog } = useUnlock(props.edit);
  if (!props.edit.enabled) return null;
  return (
    <>
      <button type="button" className="backdrop-next widget-menu-button near" onClick={() => gated(() => setOpen(true))} aria-label="Widgets" title="Widgets">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3.5" y="3.5" width="7" height="7" rx="1.75" />
          <rect x="13.5" y="3.5" width="7" height="7" rx="1.75" />
          <rect x="3.5" y="13.5" width="7" height="7" rx="1.75" />
          <rect x="13.5" y="13.5" width="7" height="7" rx="1.75" />
        </svg>
      </button>
      {open && <WidgetMenu {...props} onClose={() => setOpen(false)} />}
      {dialog}
    </>
  );
}

const MODES: { mode: ShowMode; label: string }[] = [
  { mode: "always", label: "Always" },
  { mode: "standby", label: "Standby" },
  { mode: "off", label: "Off" },
];

const nameOf = (widget: Widget) => widget.title ?? views[widget.type].title ?? `${widget.type.charAt(0).toUpperCase()}${widget.type.slice(1)}`;

function WidgetMenu({ widgets, states, hidden, edit, onClose }: Props & { onClose: () => void }) {
  const [settings, setSettings] = useState<number | null>(null);
  const [forms, setForms] = useState<WidgetFields[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const dragged = useRef<number | null>(null);
  // A widget moved from the keyboard keeps focus on its handle in its new place.
  const [focus, setFocus] = useState<number | null>(null);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (focus === null) return;
    list.current?.querySelectorAll<HTMLButtonElement>(".wm-handle")[focus]?.focus();
  }, [focus, widgets]);

  // The forms follow the file, so ask again after every change to it.
  const { fields } = edit;
  useEffect(() => {
    let live = true;
    void fields().then((answer) => live && setForms(answer));
    return () => {
      live = false;
    };
  }, [fields, widgets]);

  const run = async (index: number, op: Parameters<EditApi["sendWidget"]>[1]) => {
    setBusy(true);
    const problem = await edit.sendWidget(index, op);
    setBusy(false);
    setError(problem);
    return problem;
  };

  // Dropping on a row puts the widget before it; on the space after, last.
  const drop = (target: number) => {
    const from = dragged.current;
    dragged.current = null;
    setDragging(null);
    setOver(null);
    if (from === null) return;
    const at = from < target ? target - 1 : target;
    if (at !== from) void run(from, { op: "move", index: at });
  };

  const nudge = (event: KeyboardEvent, index: number) => {
    const step = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    if (!step || busy) return;
    event.preventDefault();
    const at = index + step;
    if (at < 0 || at >= widgets.length) return;
    void run(index, { op: "move", index: at }).then((problem) => !problem && setFocus(at));
  };

  if (settings !== null && widgets[settings]) {
    return (
      <WidgetSettings
        widget={widgets[settings]}
        index={settings}
        widgets={widgets}
        states={states}
        hidden={hidden}
        form={forms?.[settings] ?? null}
        edit={edit}
        onBack={() => setSettings(null)}
        onClose={onClose}
      />
    );
  }

  return (
    <Sheet label="Widgets" onClose={onClose}>
      <div className="sheet-body wm-body">
        <h2 className="sheet-title">Widgets</h2>
        <p className="sheet-text">Drag to reorder: the wall packs tiles in this order. Standby keeps a tile off the wall until it has something to show, then it takes an idle tile's place.</p>
        <ol
          ref={list}
          className="wm-list"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            if (event.target === event.currentTarget) drop(widgets.length);
          }}
        >
          {widgets.map((widget, index) => {
            const name = nameOf(widget);
            return (
              <li
                key={`${index}-${widget.type}`}
                className={`wm-row${dragging === index ? " is-dragging" : ""}${over === index && dragging !== index ? " is-over" : ""}${widget.show === "off" ? " is-off" : ""}`}
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", String(index));
                  dragged.current = index;
                  setDragging(index);
                }}
                onDragEnd={() => {
                  dragged.current = null;
                  setDragging(null);
                  setOver(null);
                }}
                onDragOver={(event) => {
                  event.preventDefault();
                  setOver(index);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  drop(index);
                }}
              >
                <button type="button" className="wm-handle" aria-label={`Move ${name}: up and down arrow keys`} onKeyDown={(event) => nudge(event, index)}>
                  ⋮⋮
                </button>
                <span className="wm-name">
                  <span className="wm-title">{name}</span>
                  <span className="wm-status">{statusOf(widget, index, widgets, states, hidden)}</span>
                </span>
                <span className="wm-modes" role="group" aria-label={`Show ${name}`}>
                  {MODES.map(({ mode, label }) => (
                    <button
                      key={mode}
                      type="button"
                      className={`wm-mode${widget.show === mode ? " is-on" : ""}`}
                      aria-pressed={widget.show === mode}
                      disabled={busy}
                      onClick={() => widget.show !== mode && void run(index, { op: "show", show: mode })}
                    >
                      {label}
                    </button>
                  ))}
                </span>
                <button type="button" className="pill wm-open" onClick={() => setSettings(index)} aria-label={`${name} settings`}>
                  Settings
                </button>
              </li>
            );
          })}
        </ol>
        {error && <p className="sheet-error">{error}</p>}
        <div className="sheet-actions">
          <BuildInfo />
          <button type="button" className="pill pill-dark" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </Sheet>
  );
}

export type Health = { version: string; build: string | null; built: string | null };

// Which Marquee the server runs, so you can tell an update landed: the
// version, the client build's hash, and when it was built.
function BuildInfo() {
  const [health, setHealth] = useState<Health | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    fetch("/api/health", { signal: stop.signal })
      .then((response) => (response.ok ? (response.json() as Promise<Health>) : null))
      .then(setHealth, () => {});
    return () => stop.abort();
  }, []);
  if (!health) return null;
  return (
    <span className="wm-build" title={health.build ? `Build ${health.build}` : undefined}>
      {buildLine(health)}
    </span>
  );
}

// "Marquee 0.2.1, build 1a2b3c4d, Dec 17, 2:15 PM", or "dev build" in dev.
export function buildLine({ version, build, built }: Health, locale?: string): string {
  if (!build) return `Marquee ${version}, dev build`;
  const when = built ? new Date(built).toLocaleString(locale, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : null;
  return [`Marquee ${version}`, `build ${build.slice(0, 8)}`, when].filter(Boolean).join(", ");
}

// A line under each name saying where the tile is now.
function statusOf(widget: Widget, index: number, widgets: readonly Widget[], states: WidgetStates, hidden: ReadonlySet<number>): string {
  if (widget.show === "off") return "Off the wall";
  const shown = !hidden.has(index);
  if (widget.show === "standby") {
    if (!shown) return "Standing by";
    const takes = states[widgetId(0, index)]?.takes;
    const taken = takes ? widgets[Number(takes.split(".")[1])] : undefined;
    return taken ? `On the wall in ${nameOf(taken)}'s place` : "On the wall";
  }
  return shown ? "On the wall" : "No room on this screen";
}

type SettingsProps = {
  widget: Widget;
  index: number;
  widgets: readonly Widget[];
  states: WidgetStates;
  hidden: ReadonlySet<number>;
  form: WidgetFields | null;
  edit: EditApi;
  onBack: () => void;
  onClose: () => void;
};

type Draft = Record<string, string | boolean | string[]>;

// One widget's settings, built from its schema. A field left empty goes back
// to its default; a field set in .env shows locked.
function WidgetSettings({ widget, index, widgets, states, hidden, form, edit, onBack, onClose }: SettingsProps) {
  const name = nameOf(widget);
  const view = views[widget.type];
  const values = widget as unknown as Record<string, unknown>;
  const initial = (field: Field): string | boolean | string[] => draftOf(field, values[field.key]);
  const [draft, setDraft] = useState<Draft>({});
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);

  const fields = (form?.fields ?? []).filter((field) => field.key !== "replaces" || widget.show === "standby");
  const changed = fields.filter((field) => field.key in draft && JSON.stringify(draft[field.key]) !== JSON.stringify(initial(field)));

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (changed.length === 0) return;
    const out: Record<string, string | number | boolean | string[] | null> = {};
    for (const field of changed) {
      const value = valueOf(field, draft[field.key]!);
      if (value === undefined) return setError(`${field.label} takes a number`);
      out[field.key] = value;
    }
    setBusy(true);
    const problem = await edit.sendWidget(index, { op: "set", values: out });
    setBusy(false);
    setError(problem);
    if (!problem) {
      setDraft({});
      setSaved(true);
    }
  };

  const set = (key: string, value: string | boolean | string[]) => {
    setSaved(false);
    setDraft((current) => ({ ...current, [key]: value }));
  };

  // Keys the widget's own editor covers need no pointer to the file.
  const elsewhere = (form?.elsewhere ?? []).filter((key) => key !== view.editor?.key && key !== view.editsOnTile?.key);
  const Editor = view.editor?.component as ComponentType<EditorProps<Widget["type"]>> | undefined;

  return (
    <>
      <Sheet label={`${name} settings`} onClose={onClose}>
        <form className="sheet-body wm-body" onSubmit={save}>
          <button type="button" className="wm-back" onClick={onBack}>
            ‹ Widgets
          </button>
          <h2 className="sheet-title">{name}</h2>
          {form === null ? (
            <p className="sheet-text">Loading the settings</p>
          ) : (
            <div className="wm-fields">
              {fields.map((field) =>
                field.key === "replaces" ? (
                  <Replaces
                    key={field.key}
                    index={index}
                    widgets={widgets}
                    value={splitList((draft.replaces as string | undefined) ?? (initial(field) as string))}
                    onChange={(next) => set("replaces", next.join(", "))}
                  />
                ) : (
                  <FieldRow
                    key={field.key}
                    field={field.key === "title" && field.default === undefined && view.title ? { ...field, default: view.title } : field}
                    value={draft[field.key] ?? initial(field)}
                    onChange={(next) => set(field.key, next)}
                  />
                ),
              )}
            </div>
          )}
          {(view.editor || view.editsOnTile) && (
            <div className="wm-editors">
              {Editor && (
                <button type="button" className="pill" onClick={() => setEditing(true)}>
                  {view.editor!.label}
                </button>
              )}
              {view.editsOnTile && (
                <button
                  type="button"
                  className="pill"
                  disabled={hidden.has(index)}
                  onClick={() => {
                    onClose();
                    window.dispatchEvent(new CustomEvent(EDIT_TILE, { detail: index }));
                  }}
                >
                  {view.editsOnTile.label}
                </button>
              )}
              {view.editsOnTile && hidden.has(index) && <span className="sheet-text">Put the tile on the wall to edit it there.</span>}
            </div>
          )}
          {elsewhere.length > 0 && <p className="sheet-text">Change {andList(elsewhere)} in dashboard.yaml.</p>}
          {error && <p className="sheet-error">{error}</p>}
          <div className="sheet-actions">
            {saved && changed.length === 0 && <span className="wm-saved">Saved</span>}
            <button type="button" className="pill" onClick={onBack}>
              Back
            </button>
            <button type="submit" className="pill pill-dark" disabled={busy || changed.length === 0}>
              Save
            </button>
          </div>
        </form>
      </Sheet>
      {editing && Editor && <Editor widget={widget} state={states[widgetId(0, index)]} title={name} page={0} index={index} widgets={widgets} states={states} edit={edit} onClose={() => setEditing(false)} />}
    </>
  );
}

function FieldRow({ field, value, onChange }: { field: Field; value: string | boolean | string[]; onChange: (value: string | boolean | string[]) => void }) {
  const id = `wm-${field.key}`;
  if (field.locked) {
    return (
      <div className="wm-field">
        <span className="wm-label">{field.label}</span>
        <span className="wm-locked">Set in .env</span>
      </div>
    );
  }
  if (field.kind === "boolean") {
    return (
      <label className="check wm-field-check">
        <input type="checkbox" checked={value === true} onChange={(event) => onChange(event.target.checked)} />
        {field.label}
      </label>
    );
  }
  const fallback = field.default === undefined ? "" : Array.isArray(field.default) ? field.default.join(", ") : String(field.default);
  return (
    <div className="wm-field">
      <label className="wm-label" htmlFor={id}>
        {field.label}
      </label>
      {field.kind === "choice" ? (
        <select id={id} className="field" value={value as string} onChange={(event) => onChange(event.target.value)}>
          {field.optional && field.default === undefined && <option value="">Not set</option>}
          {field.options!.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      ) : (
        <>
          <input
            id={id}
            className="field"
            type={field.kind === "number" ? "number" : "text"}
            inputMode={field.kind === "number" ? "decimal" : undefined}
            min={field.min}
            max={field.max}
            step={field.integer ? 1 : "any"}
            list={field.options ? `${id}-options` : undefined}
            placeholder={fallback ? `${fallback} by default` : field.kind === "list" ? "Separate with commas" : ""}
            value={value as string}
            onChange={(event) => onChange(event.target.value)}
          />
          {field.options && (
            <datalist id={`${id}-options`}>
              {field.options.map((option) => (
                <option key={option} value={option} />
              ))}
            </datalist>
          )}
        </>
      )}
    </div>
  );
}

// The tiles a standby widget may take the place of, in order: the first idle
// one wins. Each is written as its type, or its name when two share a type.
function Replaces({ index, widgets, value, onChange }: { index: number; widgets: readonly Widget[]; value: string[]; onChange: (next: string[]) => void }) {
  const choices = widgets.flatMap((widget, at) => {
    if (at === index || widget.show !== "always") return [];
    const shared = widgets.filter((other) => other.type === widget.type).length > 1;
    const key = shared && widget.title ? widget.title : widget.type;
    return [{ key, name: nameOf(widget), matches: (entry: string) => entry === widget.type || entry === widget.title }];
  });
  const rank = (choice: (typeof choices)[number]) => value.findIndex(choice.matches);
  return (
    <fieldset className="wm-field wm-replaces">
      <legend className="wm-label">Takes the place of</legend>
      <p className="sheet-text">{value.length ? "In this order, the first one that is idle." : "None picked: the last idle tile on the wall."}</p>
      <div className="choices">
        {choices.map((choice) => {
          const at = rank(choice);
          return (
            <button
              key={`${choice.key}-${choice.name}`}
              type="button"
              className={`pill${at >= 0 ? " pill-dark" : ""}`}
              aria-pressed={at >= 0}
              onClick={() => onChange(at >= 0 ? value.filter((entry) => !choice.matches(entry)) : [...value, choice.key])}
            >
              {at >= 0 && <span className="wm-rank">{at + 1}</span>}
              {choice.name}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

// A value from the config as its form control holds it.
function draftOf(field: Field, value: unknown): string | boolean | string[] {
  if (field.kind === "boolean") return value === true;
  if (field.kind === "list") return Array.isArray(value) ? value.join(", ") : "";
  if (value === undefined || value === null) return field.kind === "choice" ? String(field.default ?? "") : "";
  return String(value);
}

// What the form sends for a field: null goes back to the default. Undefined
// means the text is not a number.
function valueOf(field: Field, draft: string | boolean | string[]): string | number | boolean | string[] | null | undefined {
  if (field.kind === "boolean") return draft as boolean;
  if (field.kind === "list") {
    const items = splitList(draft as string);
    return items.length ? items : null;
  }
  const text = (draft as string).trim();
  if (!text) return null;
  if (field.kind === "number") {
    const number = Number(text);
    return Number.isFinite(number) ? number : undefined;
  }
  return text;
}

const splitList = (text: string) =>
  text
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

const andList = (keys: string[]) => (keys.length === 1 ? keys[0] : `${keys.slice(0, -1).join(", ")} and ${keys.at(-1)}`);
