import { useState, type FormEvent, type ReactNode } from "react";
import { Sheet, useUnlock } from "../widgets/EditSheet.tsx";
import { Valley, type Background, type Theme } from "./Backdrop.tsx";
import type { EditApi, WallpaperOp } from "./useEdit.ts";

// The wallpaper sheet: light, dark or auto for the whole wall, the wallpapers
// to pick from, each drawn as its light half beside its dark half, and a form
// to add a pair from two links. Every change lands in dashboard.yaml.

type Props = {
  background: Background | undefined;
  theme: Theme;
  // The key of the wallpaper on screen (Backdrop.tsx sourceOf).
  chosen: string;
  // Photos in the folder, and the one on screen when the folder is chosen.
  photos: number;
  current: string | null;
  onNext: () => void;
  edit: EditApi;
  onClose: () => void;
};

const THEMES: { theme: Theme; label: string }[] = [
  { theme: "light", label: "Light" },
  { theme: "dark", label: "Dark" },
  { theme: "auto", label: "Auto" },
];

export function WallpaperSheet({ background, theme, chosen, photos, current, onNext, edit, onClose }: Props) {
  const { gated, dialog } = useUnlock(edit);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);

  const run = (op: WallpaperOp, then?: () => void) =>
    gated(() => {
      setBusy(true);
      void edit.sendWallpaper(op).then((problem) => {
        setBusy(false);
        setError(problem);
        if (!problem) then?.();
      });
    });

  const pairs = background?.wallpapers ?? [];

  return (
    <Sheet label="Wallpaper" onClose={onClose}>
      <div className="sheet-body wp-body">
        <h2 className="sheet-title">Wallpaper</h2>
        {!edit.enabled && <p className="sheet-text">Changing the wallpaper takes an edit code. Set MARQUEE_EDIT_CODE in .env.</p>}

        <div className="wp-themes" role="group" aria-label="Appearance">
          {THEMES.map((option) => (
            <button
              key={option.theme}
              type="button"
              className={`pill${theme === option.theme ? " pill-dark" : ""}`}
              aria-pressed={theme === option.theme}
              disabled={busy || !edit.enabled}
              onClick={() => theme !== option.theme && run({ op: "theme", theme: option.theme })}
            >
              {option.label}
            </button>
          ))}
        </div>

        <ul className="wp-grid">
          <Choice name="Painted valley" active={chosen === "valley"} disabled={busy || !edit.enabled} onChoose={() => run({ op: "choose", name: "valley" })}>
            <Valley />
            <Valley night />
          </Choice>
          {background?.folder && (
            <Choice name={`Photo folder, ${photos} ${photos === 1 ? "photo" : "photos"}`} active={chosen === "folder"} disabled={busy || !edit.enabled} onChoose={() => run({ op: "choose", name: "folder" })}>
              {current ? <img src={current} alt="" /> : <span className="wp-blank">{background.folder}</span>}
            </Choice>
          )}
          {background?.image && (
            <Choice name="Photo" active={chosen === "image"} disabled={busy || !edit.enabled} onChoose={() => run({ op: "choose", name: "image" })}>
              <img src={background.image} alt="" loading="lazy" />
            </Choice>
          )}
          {pairs.map((pair) => (
            <Choice
              key={pair.name}
              name={pair.name}
              active={chosen === pair.name}
              disabled={busy || !edit.enabled}
              onChoose={() => run({ op: "choose", name: pair.name })}
              onRemove={() => run({ op: "remove", name: pair.name })}
            >
              <img src={pair.light} alt="" loading="lazy" />
              {pair.dark ? <img src={pair.dark} alt="" loading="lazy" /> : <img src={pair.light} alt="" loading="lazy" className="is-dimmed" />}
            </Choice>
          ))}
        </ul>

        {chosen === "folder" && photos > 1 && (
          <button type="button" className="pill wp-next" onClick={onNext}>
            Next photo
          </button>
        )}

        {adding ? (
          <AddPair busy={busy} onAdd={(op) => run(op, () => setAdding(false))} onCancel={() => setAdding(false)} />
        ) : (
          edit.enabled && (
            <button type="button" className="pill pill-dashed wp-add" onClick={() => gated(() => setAdding(true))}>
              Add a wallpaper
            </button>
          )
        )}

        {error && <p className="sheet-error">{error}</p>}
        <div className="sheet-actions">
          <button type="button" className="pill pill-dark" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
      {dialog}
    </Sheet>
  );
}

// One wallpaper: its light half beside its dark half, a name, and × for one
// of yours. The one on screen wears a ring.
function Choice({ name, active, disabled, onChoose, onRemove, children }: { name: string; active: boolean; disabled: boolean; onChoose: () => void; onRemove?: () => void; children: ReactNode }) {
  return (
    <li className={`wp-choice${active ? " is-active" : ""}`}>
      <button type="button" className="wp-pick" aria-pressed={active} disabled={disabled} onClick={() => !active && onChoose()}>
        <span className="wp-thumb">{children}</span>
        <span className="wp-name">{name}</span>
      </button>
      {onRemove && (
        <button type="button" className="bookmark-remove wp-remove" disabled={disabled} onClick={onRemove} aria-label={`Remove ${name}`}>
          ×
        </button>
      )}
    </li>
  );
}

function AddPair({ busy, onAdd, onCancel }: { busy: boolean; onAdd: (op: WallpaperOp) => void; onCancel: () => void }) {
  const [name, setName] = useState("");
  const [light, setLight] = useState("");
  const [dark, setDark] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onAdd({ op: "add", name: name.trim(), light: light.trim(), ...(dark.trim() ? { dark: dark.trim() } : {}) });
  };
  return (
    <form className="wp-form" onSubmit={submit}>
      <input className="field" value={name} placeholder="Name, such as Big Sur" aria-label="Wallpaper name" autoFocus onChange={(event) => setName(event.target.value)} />
      <input className="field" type="url" value={light} placeholder="Light version link" aria-label="Light version link" onChange={(event) => setLight(event.target.value)} />
      <input className="field" type="url" value={dark} placeholder="Dark version link (optional)" aria-label="Dark version link" onChange={(event) => setDark(event.target.value)} />
      <div className="sheet-actions">
        <button type="button" className="pill" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="pill pill-dark" disabled={busy || !name.trim() || !light.trim()}>
          Add
        </button>
      </div>
    </form>
  );
}
