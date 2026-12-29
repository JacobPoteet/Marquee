import { useEffect, useRef, useState, type ComponentType, type FormEvent, type KeyboardEvent } from "react";
import { CLUTTER, widgetId, type Clutter, type Widget, type WidgetStates } from "../shared/schema.ts";
import type { Field, FieldValue, Fields, ShowMode, WidgetFields } from "../shared/fields.ts";
import { views, type EditorProps } from "../widgets/views.ts";
import { useUnlock } from "../widgets/EditSheet.tsx";
import { catalogOf } from "../widgets/catalog.ts";
import { AddWidget } from "./AddWidget.tsx";
import { KeyList, type SetupState } from "./Setup.tsx";
import type { EditApi } from "./useEdit.ts";

// The settings window's Widgets tab: every widget on the page, switched
// always, standby or off, dragged into the order the wall packs them in, a way
// to add one, and each one's settings and keys. It is behind the edit code, and every change lands in
// dashboard.yaml.

export type WidgetsProps = {
  widgets: readonly Widget[];
  states: WidgetStates;
  // Tiles the wall is not showing now: off, standing by, or out of room.
  hidden: ReadonlySet<number>;
  // How long a standby widget stays up, in minutes, and how full they keep
  // the wall, or null while the config has turns switched off.
  turns: { stay: number; clutter: Clutter } | null;
  edit: EditApi;
  setup: SetupState;
};

// The list stays shut until this browser has entered the edit code.
export function WidgetsPanel(props: WidgetsProps & Opened) {
  const { gated, dialog } = useUnlock(props.edit);
  if (props.edit.unlocked) return <WidgetMenu {...props} />;
  return (
    <>
      <h2 className="sheet-title">Widgets</h2>
      <p className="sheet-text">Changing the widgets takes the edit code.</p>
      <button type="button" className="pill pill-dark st-start" onClick={() => gated(() => undefined)}>
        Enter the code
      </button>
      {dialog}
    </>
  );
}

// The widget whose own settings are open, by its place on the page.
// `adding` is the list of types to add, or the form for one of them.
type Opened = { settings: number | null; onSettings: (index: number | null) => void; adding: string | true | null; onAdding: (adding: string | true | null) => void };

const MODES: { mode: ShowMode; label: string }[] = [
  { mode: "always", label: "Always" },
  { mode: "standby", label: "Standby" },
  { mode: "off", label: "Off" },
];

// Turn lengths the menu offers, in minutes.
const STAYS = [5, 10, 15, 20, 30, 60];
const CLUTTERS: Record<Clutter, { label: string; about: string }> = {
  minimal: { label: "Minimal", about: "One standby tile at a time, and sometimes none." },
  light: { label: "Light", about: "One or two standby tiles, so plenty stays empty." },
  balanced: { label: "Balanced", about: "One to three standby tiles, with some room left empty." },
  full: { label: "Full", about: "As many standby tiles as fit." },
};

// The type the file gives, for a widget that cannot run yet as well.
const typeOf = (widget: Widget): string => (widget.type === "unready" ? widget.of : widget.type);
const viewOf = (widget: Widget) => views[(widget.type === "unready" && widget.of in views ? widget.of : widget.type) as Widget["type"]];
const nameOf = (widget: Widget) => widget.title ?? viewOf(widget).title ?? catalogOf(typeOf(widget))?.name ?? typeOf(widget);

function WidgetMenu({ widgets, states, hidden, turns, edit, setup, settings, onSettings, adding, onAdding }: WidgetsProps & Opened) {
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

  if (adding !== null) {
    return (
      <AddWidget
        first={adding === true ? null : adding}
        edit={edit}
        onBack={() => onAdding(null)}
        onAdded={() => {
          onAdding(null);
          onSettings(widgets.length);
        }}
      />
    );
  }

  if (settings !== null && widgets[settings]) {
    return (
      <WidgetSettings
        key={settings}
        widget={widgets[settings]}
        index={settings}
        widgets={widgets}
        states={states}
        form={forms?.[settings] ?? null}
        edit={edit}
        setup={setup}
        onBack={() => onSettings(null)}
      />
    );
  }

  return (
    <>
      <h2 className="sheet-title">Widgets</h2>
      <p className="sheet-text">Drag to reorder: the wall packs tiles in this order. Standby tiles take turns in the wall's free room, and come up first when something happens or there is something new.</p>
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
              {!(widget.type === "unready" && widget.why === "unknown") && (
                <>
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
                  <button type="button" className="pill wm-open" onClick={() => onSettings(index)} aria-label={`${name} settings`}>
                    Settings
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ol>
      <button type="button" className="pill pill-dashed wm-add" onClick={() => onAdding(true)}>
        Add a widget
      </button>
      {turns && widgets.some((widget) => widget.show === "standby") && (
        <div className="wm-turns">
          <div className="wm-stay">
            <span className="wm-label">Clutter</span>
            <span className="wm-modes" role="group" aria-label="How cluttered the wall is">
              {CLUTTER.map((level) => (
                <button
                  key={level}
                  type="button"
                  className={`wm-mode${turns.clutter === level ? " is-on" : ""}`}
                  aria-pressed={turns.clutter === level}
                  disabled={busy}
                  onClick={() => turns.clutter !== level && void run(0, { op: "turns", clutter: level })}
                >
                  {CLUTTERS[level].label}
                </button>
              ))}
            </span>
          </div>
          <label className="wm-stay">
            <span className="wm-label">Each stays at least</span>
            <select className="field" value={turns.stay} disabled={busy} onChange={(event) => void run(0, { op: "turns", stay: Number(event.target.value) })}>
              {[...new Set([...STAYS, turns.stay])].sort((a, b) => a - b).map((minutes) => (
                <option key={minutes} value={minutes}>
                  {minutes} min
                </option>
              ))}
            </select>
          </label>
          <p className="wm-about">{CLUTTERS[turns.clutter].about}</p>
        </div>
      )}
      {error && <p className="sheet-error">{error}</p>}
    </>
  );
}

// A line under each name saying where the tile is now.
export function statusOf(widget: Widget, index: number, widgets: readonly Widget[], states: WidgetStates, hidden: ReadonlySet<number>): string {
  if (widget.type === "unready" && (widget.show !== "off" || widget.why === "unknown")) return widget.text;
  if (widget.show === "off") return "Off the wall";
  const shown = !hidden.has(index);
  if (widget.show === "standby") {
    const state = states[widgetId(0, index)];
    if (!shown) {
      if (state?.status === "error" || state?.status === "stale") return "Not answering";
      if (state?.next === 1) return "Up next";
      if (state?.next) return `${state.next - 1} ahead of it in line`;
      return widget.rotate ? "Nothing to show now" : "Waiting for something new";
    }
    const taken = state?.takes ? widgets[Number(state.takes.split(".")[1])] : undefined;
    const why = state?.turn === "new" ? "On the wall with something new" : state?.turn === "turn" ? "On the wall for its turn" : "On the wall";
    return taken ? `${why}, in ${nameOf(taken)}'s place` : why;
  }
  return shown ? "On the wall" : "No room on this screen";
}

type SettingsProps = {
  widget: Widget;
  index: number;
  widgets: readonly Widget[];
  states: WidgetStates;
  form: WidgetFields | null;
  edit: EditApi;
  setup: SetupState;
  onBack: () => void;
};

// A form control's value: text (a list as "a, b"), a checkbox, a group's
// controls, or a row of controls per row.
type DraftPlain = string | boolean;
type DraftRecord = Record<string, DraftPlain>;
export type DraftValue = DraftPlain | DraftRecord | DraftRecord[];
type Draft = Record<string, DraftValue>;

// One widget's settings, built from its schema. A field left empty goes back
// to its default; a field set in .env shows locked.
function WidgetSettings({ widget, index, widgets, states, form, edit, setup, onBack }: SettingsProps) {
  const name = nameOf(widget);
  const view = viewOf(widget);
  // One that cannot run yet has no editor of its own to open: its form holds
  // what the file says so far.
  const editor = widget.type === "unready" ? undefined : view.editor;
  const values = widget.type === "unready" ? widget.given : (widget as unknown as Record<string, unknown>);
  const keys = (setup.info?.keys ?? []).filter((key) => key.widget === index);
  const initial = (field: Field): DraftValue => draftOf(field, values[field.key]);
  const [draft, setDraft] = useState<Draft>({});
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);

  // The widget's own editor covers its key, such as stocks' symbols.
  const fields = (form?.fields ?? []).filter((field) => ((field.key !== "replaces" && field.key !== "rotate") || widget.show === "standby") && field.key !== editor?.key);
  const changed = fields.filter((field) => field.key in draft && JSON.stringify(draft[field.key]) !== JSON.stringify(initial(field)));

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (changed.length === 0) return;
    const out: Record<string, FieldValue> = {};
    for (const field of changed) {
      const value = valueOf(field, draft[field.key]!);
      if (value === undefined) return setError(`${field.label}: a number is not a number`);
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

  const set = (key: string, value: DraftValue) => {
    setSaved(false);
    setDraft((current) => ({ ...current, [key]: value }));
  };

  // Keys the widget's own editor covers need no pointer to the file.
  const elsewhere = (form?.elsewhere ?? []).filter((key) => key !== editor?.key);
  const Editor = editor?.component as ComponentType<EditorProps<Widget["type"]>> | undefined;

  return (
    <>
      <form className="st-form" aria-label={`${name} settings`} onSubmit={save}>
        <button type="button" className="wm-back" onClick={onBack}>
          ‹ Widgets
        </button>
        <h2 className="sheet-title">{name}</h2>
        {form === null ? (
          <p className="sheet-text">Loading the settings</p>
        ) : (
          <div className="wm-fields">
            {widget.type === "unready" && widget.why === "value" && <p className="sheet-error wm-wide">{widget.text}</p>}
            {keys.length > 0 && (
              <div className="wm-wide">
                <KeyList keys={keys} setup={setup} edit={edit} />
              </div>
            )}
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
                  id={`wm-${field.key}`}
                  field={field.key === "title" && field.default === undefined && view.title ? { ...field, default: view.title } : field}
                  value={draft[field.key] ?? initial(field)}
                  onChange={(next) => set(field.key, next)}
                />
              ),
            )}
          </div>
        )}
        {Editor && (
          <div className="wm-editors">
            <button type="button" className="pill" onClick={() => setEditing(true)}>
              {editor!.label}
            </button>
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
      {editing && Editor && <Editor widget={widget} state={states[widgetId(0, index)]} title={name} page={0} index={index} widgets={widgets} states={states} edit={edit} onClose={() => setEditing(false)} />}
    </>
  );
}

export function FieldRow({ id, field, value, onChange }: { id: string; field: Field; value: DraftValue; onChange: (value: DraftValue) => void }) {
  if (field.locked) {
    return (
      <div className={`wm-field${field.kind === "group" || field.kind === "rows" ? " wm-wide" : ""}`}>
        <span className="wm-label">{field.label}</span>
        <span className="wm-locked">Set in .env</span>
      </div>
    );
  }
  if (field.kind === "group") return <GroupField id={id} field={field} value={value as DraftRecord} onChange={onChange} />;
  if (field.kind === "rows") return <RowsField id={id} field={field} value={value as DraftRecord[]} onChange={onChange} />;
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
              {field.words?.[option] ?? option}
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

// A nested setting, such as the clock's weather: its fields side by side.
// Clear leaves it out of the file.
function GroupField({ id, field, value, onChange }: { id: string; field: Field; value: DraftRecord; onChange: (value: DraftRecord) => void }) {
  return (
    <fieldset className="wm-field wm-wide wm-group">
      <legend className="wm-label">{field.label}</legend>
      <div className="wm-subfields">
        {shownFields(field).map((inner) => (
          <FieldRow key={inner.key} id={`${id}-${inner.key}`} field={inner} value={value[inner.key]!} onChange={(next) => onChange({ ...value, [inner.key]: next as DraftPlain })} />
        ))}
      </div>
      {field.optional && (
        <button type="button" className="pill wm-clear" onClick={() => onChange(blankRecord(field))}>
          Clear
        </button>
      )}
    </fieldset>
  );
}

// A list of nested settings, such as homelab's services: a card per row,
// dragged or moved with the arrow keys on its handle, removed with x.
function RowsField({ id, field, value, onChange }: { id: string; field: Field; value: DraftRecord[]; onChange: (value: DraftRecord[]) => void }) {
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const dragged = useRef<number | null>(null);
  const handles = useRef<HTMLOListElement>(null);
  // A row moved from the keyboard keeps focus on its handle in its new place.
  const focus = useRef<number | null>(null);
  useEffect(() => {
    if (focus.current === null) return;
    handles.current?.querySelectorAll<HTMLButtonElement>(".wm-handle")[focus.current]?.focus();
    focus.current = null;
  }, [value]);

  const move = (from: number, to: number) => {
    if (to < 0 || to >= value.length || to === from) return;
    const next = [...value];
    const [row] = next.splice(from, 1);
    next.splice(to, 0, row!);
    onChange(next);
  };

  // Dropping on a row puts the dragged one in its place.
  const drop = (target: number) => {
    const from = dragged.current;
    dragged.current = null;
    setDragging(null);
    setOver(null);
    if (from !== null) move(from, target);
  };

  const fewest = field.min ?? 0;
  return (
    <fieldset className="wm-field wm-wide wm-rowsfield">
      <legend className="wm-label">{field.label}</legend>
      <ol className="wm-rows" ref={handles}>
        {value.map((row, i) => (
          <li
            key={i}
            className={`wm-rowcard${dragging === i ? " is-dragging" : ""}${over === i && dragging !== i ? " is-over" : ""}`}
            onDragOver={(event) => {
              if (dragged.current === null) return;
              event.preventDefault();
              setOver(i);
            }}
            onDrop={(event) => {
              event.preventDefault();
              drop(i);
            }}
          >
            <button
              type="button"
              className="wm-handle"
              draggable
              aria-label={`Move row ${i + 1}: up and down arrow keys`}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", String(i));
                dragged.current = i;
                setDragging(i);
              }}
              onDragEnd={() => {
                dragged.current = null;
                setDragging(null);
                setOver(null);
              }}
              onKeyDown={(event) => {
                const step = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
                if (!step) return;
                event.preventDefault();
                const to = i + step;
                if (to < 0 || to >= value.length) return;
                focus.current = to;
                move(i, to);
              }}
            >
              ⋮⋮
            </button>
            <div className="wm-subfields">
              {shownFields(field).map((inner) => (
                <FieldRow
                  key={inner.key}
                  id={`${id}-${i}-${inner.key}`}
                  field={inner}
                  value={row[inner.key]!}
                  onChange={(next) => onChange(value.map((other, at) => (at === i ? { ...other, [inner.key]: next as DraftPlain } : other)))}
                />
              ))}
            </div>
            <button type="button" className="bookmark-remove" disabled={value.length <= fewest} onClick={() => onChange(value.filter((_, at) => at !== i))} aria-label={`Remove row ${i + 1}`}>
              ×
            </button>
          </li>
        ))}
      </ol>
      <button type="button" className="pill pill-dashed wm-add" onClick={() => onChange([...value, blankRecord(field)])}>
        Add
      </button>
    </fieldset>
  );
}

// The tiles a standby widget may take the place of, in order: the first idle
// one wins. Each is written as its type, or its name when two share a type.
function Replaces({ index, widgets, value, onChange }: { index: number; widgets: readonly Widget[]; value: string[]; onChange: (next: string[]) => void }) {
  const choices = widgets.flatMap((widget, at) => {
    if (at === index || widget.show !== "always") return [];
    const shared = widgets.filter((other) => typeOf(other) === typeOf(widget)).length > 1;
    const key = shared && widget.title ? widget.title : typeOf(widget);
    return [{ key, name: nameOf(widget), matches: (entry: string) => entry === typeOf(widget) || entry === widget.title }];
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

// What the form draws of a group or a row.
const shownFields = (field: Field) => field.fields!.filter((inner) => !inner.follows);

// A value from the config as its form control holds it.
export function draftOf(field: Field, value: unknown): DraftValue {
  if (field.kind === "group") return recordOf(field, value);
  if (field.kind === "rows") return Array.isArray(value) ? value.map((row) => recordOf(field, typeof row === "string" && field.bare ? { [field.bare]: row } : row)) : [];
  if (field.kind === "boolean") return value === undefined ? field.default === true : value === true;
  if (field.kind === "list") return Array.isArray(value) ? value.join(", ") : "";
  if (value === undefined || value === null) return field.kind === "choice" ? String(field.default ?? "") : "";
  return String(value);
}

function recordOf(field: Field, value: unknown): DraftRecord {
  const record = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  // A field that follows another starts as what that one says in the file.
  return Object.fromEntries(field.fields!.map((inner) => [inner.key, draftOf(inner, record[inner.key] ?? (inner.follows && record[inner.follows])) as DraftPlain]));
}

export const blankRecord = (field: Field): DraftRecord => recordOf(field, {});

// What the form sends for a field: null goes back to the default. Undefined
// means a number field holds something that is not one.
export function valueOf(field: Field, draft: DraftValue): FieldValue | undefined {
  if (field.kind === "group") {
    const record = recordValue(field, draft as DraftRecord);
    return record && Object.keys(record).length === 0 ? null : record;
  }
  if (field.kind === "rows") {
    const rows: Fields[] = [];
    for (const row of draft as DraftRecord[]) {
      const record = recordValue(field, row);
      if (!record) return undefined;
      // A row with nothing to show may still hold a key.
      if (Object.keys(record).length || field.keyed) rows.push(record);
    }
    return rows.length || !field.optional ? rows : null;
  }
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

// A group's or a row's values, leaving out each one that is empty or its
// default, so a news feed with only its URL stays a bare URL in the file.
function recordValue(field: Field, draft: DraftRecord): Fields | undefined {
  const record: Fields = {};
  for (const inner of field.fields!) {
    const value = valueOf(inner, draft[inner.key] ?? "");
    if (value === undefined) return undefined;
    if (value === null || JSON.stringify(value) === JSON.stringify(inner.default)) continue;
    // Nothing to remember until the followed field changes.
    if (inner.follows && value === String(draft[inner.follows] ?? "").trim()) continue;
    record[inner.key] = value as Fields[string];
  }
  return record;
}

const splitList = (text: string) =>
  text
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

const andList = (keys: string[]) => (keys.length === 1 ? keys[0] : `${keys.slice(0, -1).join(", ")} and ${keys.at(-1)}`);
