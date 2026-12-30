import { useEffect, useState, type FormEvent } from "react";
import type { Field, FieldValue } from "../shared/fields.ts";
import type { Addable } from "../shared/setup.ts";
import type { EditApi } from "./useEdit.ts";
import { blankRecord, draftOf, FieldRow, valueOf, type DraftValue } from "./WidgetMenu.tsx";

// Adds a widget: a list of the types, then the few settings the one picked
// cannot do without. The rest, and any key, are in its own settings, which
// open next.

export function AddWidget({ first, edit, onBack, onAdded }: { first: string | null; edit: EditApi; onBack: () => void; onAdded: () => void }) {
  const [types, setTypes] = useState<Addable[] | null>(null);
  const [picked, setPicked] = useState(first);
  const { addable } = edit;
  useEffect(() => {
    let live = true;
    void addable().then((answer) => live && setTypes(answer));
    return () => {
      live = false;
    };
  }, [addable]);

  const type = types?.find((each) => each.type === picked);
  if (type) return <AddForm key={type.type} of={type} edit={edit} onBack={() => setPicked(null)} onAdded={onAdded} />;
  return (
    <>
      <button type="button" className="wm-back" data-escape onClick={onBack}>
        ‹ Widgets
      </button>
      <h2 className="sheet-title">Add a widget</h2>
      <ul className="wm-list">
        {types?.map((each) => (
          <li key={each.type}>
            <button type="button" className="su-type" onClick={() => setPicked(each.type)}>
              <span className="wm-title">{each.name}</span>
              <span className="su-used">{each.about}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

export function AddForm({ of: { type, name, about, fields, start }, edit, onBack, onAdded }: { of: Addable; edit: EditApi; onBack: () => void; onAdded: () => void }) {
  const [draft, setDraft] = useState<Record<string, DraftValue>>(() => Object.fromEntries(fields.map((field) => [field.key, startOf(field, start[field.key])])));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const add = async (event: FormEvent) => {
    event.preventDefault();
    const values: Record<string, FieldValue> = {};
    for (const field of fields) {
      const value = valueOf(field, draft[field.key]!);
      if (value === undefined) return setError(`${field.label}: a number is not a number`);
      if (value !== null) values[field.key] = value;
    }
    setBusy(true);
    const problem = await edit.sendWidget(0, { op: "add", type, values });
    setBusy(false);
    setError(problem);
    if (!problem) onAdded();
  };

  return (
    <form className="st-form" aria-label={`Add ${name}`} onSubmit={add}>
      <button type="button" className="wm-back" data-escape onClick={onBack}>
        ‹ Add a widget
      </button>
      <h2 className="sheet-title">{name}</h2>
      <p className="sheet-text">{about}</p>
      {fields.length > 0 && (
        <div className="wm-fields">
          {fields.map((field) => (
            <FieldRow key={field.key} id={`add-${field.key}`} field={field} value={draft[field.key]!} onChange={(next) => setDraft((current) => ({ ...current, [field.key]: next }))} />
          ))}
        </div>
      )}
      {error && <p className="sheet-error">{error}</p>}
      <div className="sheet-actions">
        <button type="button" className="pill" onClick={onBack}>
          Back
        </button>
        <button type="submit" className="pill pill-dark" disabled={busy}>
          Add to the wall
        </button>
      </div>
    </form>
  );
}

// A list the widget needs starts with a row to fill in.
const startOf = (field: Field, start: unknown): DraftValue => (field.kind === "rows" && start === undefined && field.min ? [blankRecord(field)] : draftOf(field, start));
