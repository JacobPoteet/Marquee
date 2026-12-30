import { useCallback, useEffect, useId, useState } from "react";
import { WELCOME, type Key, type Offer, type SetupInfo } from "../shared/setup.ts";
import type { ConfigState } from "../shared/schema.ts";
import { Sheet, useUnlock } from "../widgets/EditSheet.tsx";
import { openSettings } from "./openSettings.ts";
import type { EditApi } from "./useEdit.ts";

// Setting Marquee up without leaving it: the Setup tab with every key and what
// Marquee did not understand in your files, and the sheet that walks through
// what is new or missing as the app opens.

export type SetupState = { info: SetupInfo | null; refresh: () => Promise<void> };

// Asked again after every change to the files, which the config event tells.
export function useSetup(edit: EditApi, state: ConfigState | null): SetupState {
  const [info, setInfo] = useState<SetupInfo | null>(null);
  const { setup, unlocked } = edit;
  const refresh = useCallback(async () => setInfo(await setup()), [setup]);
  const at = state?.loadedAt;
  useEffect(() => {
    if (!unlocked || at === undefined) return;
    let live = true;
    void setup().then((answer) => live && setInfo(answer));
    return () => {
      live = false;
    };
  }, [setup, unlocked, at]);
  return { info: unlocked ? info : null, refresh };
}

// Whether the Settings gear wears its dot: a key to add, or a note nobody has
// read yet.
export const wantsLook = (info: SetupInfo | null): boolean => info !== null && (info.keys.some((key) => key.ask) || info.notes.some((note) => !note.read));

/* One key. */

type KeyProps = { of: Key; setup: SetupState; edit: EditApi };

// Where to get a key, a box to paste it in, and a button that tries it before
// it is saved. Not a form of its own, since a widget's settings are one and
// hold these.
export function KeyForm({ of: key, setup, edit, later, onSaved }: KeyProps & { later?: { label: string; run: () => void }; onSaved: (tested: boolean) => void }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  // What went wrong, and whether that was the test, which saving may skip.
  const [problem, setProblem] = useState<{ error: string; tested: boolean } | null>(null);
  const id = useId();

  const save = async (untested: boolean) => {
    if (busy || !value.trim()) return;
    setBusy(true);
    const result = await edit.sendKey(key.id, value, untested);
    setBusy(false);
    if (!result.ok) return setProblem(result);
    setValue("");
    setProblem(null);
    await setup.refresh();
    onSaved(result.tested);
  };

  if (!setup.info?.here) {
    return <p className="sheet-text">{key.name ? `Add this on the PC that runs Marquee, or set ${key.name} in its .env.` : "Add this on the PC that runs Marquee."}</p>;
  }
  return (
    <div className="su-form">
      <p className="sheet-text" id={`${id}-from`}>
        {key.from}{" "}
        {key.link && (
          <a className="su-link" href={key.link} target="_blank" rel="noreferrer">
            Open the page
          </a>
        )}
      </p>
      <input
        className="field"
        type={key.plain ? "text" : "password"}
        autoComplete="off"
        spellCheck={false}
        autoFocus
        placeholder={`Paste the ${key.label.replace(/ \(.*\)$/, "")}`}
        aria-label={key.label}
        aria-describedby={`${id}-from`}
        value={value}
        disabled={busy}
        onChange={(event) => {
          setValue(event.target.value);
          setProblem(null);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          void save(false);
        }}
      />
      {problem && (
        <p className="sheet-error" role="alert">
          {problem.error.replace(/\.$/, "")}.
        </p>
      )}
      <div className="sheet-actions">
        {later && (
          <button type="button" className="pill" disabled={busy} onClick={later.run}>
            {later.label}
          </button>
        )}
        {problem?.tested && (
          <button type="button" className="pill" disabled={busy} onClick={() => void save(true)}>
            Save anyway
          </button>
        )}
        <button type="button" className="pill pill-dark" disabled={busy || !value.trim()} onClick={() => void save(false)}>
          {busy ? "Testing" : "Test and save"}
        </button>
      </div>
    </div>
  );
}

const STATES: Record<Key["state"], string> = { saved: "Saved", missing: "Missing", optional: "Not set" };

// A key in a list, which opens in place to take a new value.
export function KeyRow({ of: key, setup, edit, used }: KeyProps & { used: boolean }) {
  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  return (
    <li className="su-key">
      <div className="st-row">
        <span className="wm-name">
          <span className="su-label">{key.label}</span>
          {used && <span className="su-used">{key.used}</span>}
        </span>
        <span className={`su-state is-${key.state}`} role="status">
          {said ?? STATES[key.state]}
        </span>
        {key.outside ? (
          <span className="su-used">Set outside Marquee</span>
        ) : (
          <button type="button" className="pill st-small" data-escape={open || undefined} aria-expanded={open} aria-label={`${open ? "Cancel" : key.state === "saved" ? "Replace" : "Add"} ${key.label}`} onClick={() => setOpen(!open)}>
            {open ? "Cancel" : key.state === "saved" ? "Replace" : "Add"}
          </button>
        )}
      </div>
      {open && (
        <KeyForm
          of={key}
          setup={setup}
          edit={edit}
          onSaved={(tested) => {
            setOpen(false);
            setSaid(tested ? "Works" : "Saved");
          }}
        />
      )}
    </li>
  );
}

export function KeyList({ keys, setup, edit, used = false }: { keys: Key[]; setup: SetupState; edit: EditApi; used?: boolean }) {
  return (
    <ul className="su-keys">
      {keys.map((key) => (
        <KeyRow key={key.id} of={key} setup={setup} edit={edit} used={used} />
      ))}
    </ul>
  );
}

/* The Setup tab. */

export function SetupPanel({ setup, edit, onOpen }: { setup: SetupState; edit: EditApi; onOpen: ((what: "dashboard" | "config" | "log") => void) | null }) {
  const { gated, dialog } = useUnlock(edit);
  const { info, refresh } = setup;
  const { sendSetup } = edit;
  // Opening the tab reads its notes, which takes the dot off the gear.
  const fresh = info?.notes.some((note) => !note.read) ?? false;
  useEffect(() => {
    if (fresh) void sendSetup({ op: "read" }).then(() => refresh());
  }, [fresh, sendSetup, refresh]);

  // By name, since the order of the file says nothing to someone looking for
  // one, with what is missing on top.
  const keys = [...(info?.keys ?? [])].sort((a, b) => a.label.localeCompare(b.label));
  const sorted = [...keys.filter((key) => key.state === "missing"), ...keys.filter((key) => key.state !== "missing")];
  return (
    <>
      <h2 className="sheet-title">Setup</h2>
      {edit.enabled && !edit.unlocked && (
        <>
          <p className="sheet-text">Keys and passwords take the edit code.</p>
          <button type="button" className="pill pill-dark st-start" onClick={() => gated(() => undefined)}>
            Enter the code
          </button>
          {dialog}
        </>
      )}
      {info && info.notes.length > 0 && (
        <section className="st-section" aria-labelledby="su-notes">
          <h3 className="st-head" id="su-notes">
            Not recognised
          </h3>
          <p className="sheet-text">Marquee skipped these and carried on. If they are for a version you have not installed yet, leave them.</p>
          <ul className="su-notes">
            {info.notes.map((note) => (
              <li key={note.id}>{note.text}</li>
            ))}
          </ul>
        </section>
      )}
      {info && (
        <section className="st-section" aria-labelledby="su-keys">
          <h3 className="st-head" id="su-keys">
            Keys and passwords
          </h3>
          <p className="sheet-text">{info.here ? "Kept in .env on this PC. Marquee never shows one again once it is saved." : "Add or replace these on the PC that runs Marquee."}</p>
          <KeyList keys={sorted} setup={setup} edit={edit} used />
        </section>
      )}
      {onOpen && (
        <section className="st-section" aria-labelledby="su-files">
          <h3 className="st-head" id="su-files">
            Files
          </h3>
          <p className="sheet-text">Marquee reloads both dashboard.yaml and .env whenever they change.</p>
          <div className="st-links">
            <button type="button" className="pill st-small" onClick={() => onOpen("dashboard")}>
              Edit dashboard.yaml
            </button>
            <button type="button" className="pill st-small" onClick={() => onOpen("config")}>
              Open config folder
            </button>
            <button type="button" className="pill st-small" onClick={() => onOpen("log")}>
              Open engine log
            </button>
          </div>
        </section>
      )}
    </>
  );
}

/* The walk through what is new or missing. */

type Step = { kind: "welcome" } | { kind: "key"; id: string } | { kind: "offer"; offer: Offer };

export function stepsOf(info: SetupInfo): Step[] {
  if (!info.here) return [];
  return [
    ...(info.welcome ? [{ kind: "welcome" } as const] : []),
    ...info.keys.filter((key) => key.ask).map((key) => ({ kind: "key", id: key.id }) as const),
    ...info.offers.map((offer) => ({ kind: "offer", offer }) as const),
  ];
}

// Comes up once as the app opens, when there is something to go through. What
// turns up later has the gear's dot and its own tile to say so.
export function SetupSheet({ setup, edit, ready }: { setup: SetupState; edit: EditApi; ready: boolean }) {
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [at, setAt] = useState(0);
  const { info } = setup;
  const [looked, setLooked] = useState(false);
  if (!looked && ready && info) {
    setLooked(true);
    setSteps(stepsOf(info));
  }

  const step = steps?.[at];
  if (!info || !steps || !step) return null;

  const next = () => setAt(at + 1);
  const answer = async (op: Parameters<EditApi["sendSetup"]>[0]) => {
    await edit.sendSetup(op);
    await setup.refresh();
  };
  const seen = (id: string) => void answer({ op: "seen", id }).then(next);
  const close = () => setSteps(null);

  const keyOf = step.kind === "key" ? step.id : step.kind === "offer" ? step.offer.key : undefined;
  const key = info.keys.find((each) => each.id === keyOf);
  return (
    <Sheet label="Set up Marquee" onClose={close}>
      <div className="sheet-body su-sheet" key={at}>
        {steps.length > 1 && (
          <span className="su-count">
            {at + 1} of {steps.length}
          </span>
        )}
        {step.kind === "welcome" ? (
          <Welcome
            edit={edit}
            onLater={() => seen(WELCOME)}
            onWidgets={() => {
              void answer({ op: "seen", id: WELCOME });
              close();
              openSettings({ tab: "widgets", add: true });
            }}
          />
        ) : step.kind === "offer" && step.offer.widget ? (
          <>
            <h2 className="sheet-title">New: {step.offer.title}</h2>
            <p className="sheet-text">{step.offer.about}</p>
            <div className="sheet-actions">
              <button type="button" className="pill" onClick={() => seen(step.offer.id)}>
                Not now
              </button>
              <button
                type="button"
                className="pill pill-dark"
                onClick={() => {
                  void answer({ op: "seen", id: step.offer.id });
                  close();
                  openSettings({ tab: "widgets", add: step.offer.widget });
                }}
              >
                Add it
              </button>
            </div>
          </>
        ) : key ? (
          <>
            <h2 className="sheet-title">{step.kind === "offer" ? `New: ${key.label}` : key.label}</h2>
            <p className="sheet-text su-why">{step.kind === "offer" ? step.offer.about : `${key.used} waits for this.`}</p>
            <KeyForm of={key} setup={setup} edit={edit} onSaved={next} later={{ label: "Not now", run: () => (step.kind === "offer" ? seen(step.offer.id) : void answer({ op: "later", id: key.id }).then(next)) }} />
          </>
        ) : (
          <>
            <h2 className="sheet-title">Already done</h2>
            <div className="sheet-actions">
              <button type="button" className="pill pill-dark" onClick={next}>
                Go on
              </button>
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
}

// "40.44, -79.99", as a map gives it.
export function placeIn(text: string): { latitude: number; longitude: number } | null {
  const found = text.trim().match(/^\(?\s*(-?\d+(?:\.\d+)?)\s*°?\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*°?\s*\)?$/);
  if (!found) return null;
  const [latitude, longitude] = [Number(found[1]), Number(found[2])];
  return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? { latitude, longitude } : null;
}

function Welcome({ edit, onLater, onWidgets }: { edit: EditApi; onLater: () => void; onWidgets: () => void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = async (then: () => void) => {
    if (!text.trim()) return then();
    const place = placeIn(text);
    if (!place) return setError("Write it as a map does, such as 40.44, -79.99");
    const problem = await edit.sendSetup({ op: "place", ...place });
    if (problem) return setError(problem);
    then();
  };
  return (
    <>
      <h2 className="sheet-title">Welcome to Marquee</h2>
      <p className="sheet-text">The wall behind this is an example to make your own. Everything here is also in Settings, under the gear in the bottom left corner.</p>
      <label className="wm-field">
        <span className="wm-label">Where the wall is, so it can follow the sun</span>
        <input className="field" placeholder="40.44, -79.99" value={text} onChange={(event) => (setText(event.target.value), setError(null))} />
        <span className="su-used">Right-click your home on Google Maps to copy it. It stays on this PC.</span>
      </label>
      {error && <p className="sheet-error">{error}.</p>}
      <div className="sheet-actions">
        <button type="button" className="pill" onClick={() => void save(onLater)}>
          {text.trim() ? "Save and close" : "Not now"}
        </button>
        <button type="button" className="pill pill-dark" onClick={() => void save(onWidgets)}>
          Add widgets
        </button>
      </div>
    </>
  );
}
