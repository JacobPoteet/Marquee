import { useState, type FormEvent, type ReactNode } from "react";
import { Sheet, useUnlock } from "../widgets/EditSheet.tsx";
import type { Place } from "../shared/sun.ts";
import type { Dynamic } from "../shared/wallpaper.ts";
import { Valley, type Background, type Theme } from "./Backdrop.tsx";
import { ScheduleSheet } from "./Schedule.tsx";
import type { EditApi, WallpaperOp } from "./useEdit.ts";

// The wallpaper sheet: light, dark or auto for the whole wall, the wallpapers
// to pick from, each dynamic one drawn as a strip of its frames through the
// sun's day, and a form to add one from two links. A .heic comes in through
// `npm run wallpaper`. Every change lands in dashboard.yaml. Clicking a
// dynamic one opens its schedule (Schedule.tsx), where it can go on the wall.

type Props = {
  background: Background | undefined;
  theme: Theme;
  // Whether the wall follows the sun: `auto` with a place to find it by.
  following: boolean;
  // Where the wall is, for the schedule's sunrise and sunset.
  place: Place | null;
  dynamics: Record<string, Dynamic>;
  // The frame on screen, marked in its wallpaper's strip.
  shown: string | null;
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

export function WallpaperSheet({ background, theme, following, place, dynamics, shown, chosen, photos, current, onNext, edit, onClose }: Props) {
  const { gated, dialog } = useUnlock(edit);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  // The dynamic wallpaper whose schedule is open.
  const [viewing, setViewing] = useState<string | null>(null);

  const run = (op: WallpaperOp, then?: () => void) =>
    gated(() => {
      setBusy(true);
      void edit.sendWallpaper(op).then((problem) => {
        setBusy(false);
        setError(problem);
        if (!problem) then?.();
      });
    });

  const wallpapers = background?.wallpapers ?? [];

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
        <p className="sheet-text">
          {theme === "auto"
            ? following
              ? "Auto follows the sun here: dark from sunset to sunrise, and a dynamic wallpaper walks through its frames as the light changes."
              : "Auto follows this screen's system appearance. Add a clock or weather tile with a place, or a location, to follow the sun instead."
            : `Dynamic wallpapers hold their ${theme} frame. Auto lets them follow the sun.`}
        </p>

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
          {wallpapers.map((wallpaper) => {
            const dynamic = dynamics[wallpaper.name];
            const frames = dynamic ? [...dynamic.frames].sort((a, b) => a.phase - b.phase) : [];
            const scheduled = frames.length > 1;
            return (
              <Choice
                key={wallpaper.name}
                name={wallpaper.name}
                detail={frames.length > 2 ? `${frames.length} frames` : undefined}
                active={chosen === wallpaper.name}
                disabled={scheduled ? false : busy || !edit.enabled}
                opens={scheduled}
                onChoose={() => (scheduled ? setViewing(wallpaper.name) : run({ op: "choose", name: wallpaper.name }))}
                onRemove={wallpaper.folder ? undefined : () => run({ op: "remove", name: wallpaper.name })}
              >
                {frames.length === 0 ? (
                  <span className="wp-blank">Loading</span>
                ) : frames.length === 1 ? (
                  [<img key="l" src={frames[0]!.thumb ?? frames[0]!.src} alt="" loading="lazy" />, <img key="d" src={frames[0]!.thumb ?? frames[0]!.src} alt="" loading="lazy" className="is-dimmed" />]
                ) : (
                  frames.map((frame) => <img key={frame.src} src={frame.thumb ?? frame.src} alt="" loading="lazy" className={frame.src === shown ? "is-shown" : undefined} />)
                )}
              </Choice>
            );
          })}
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
              Add from two links
            </button>
          )
        )}

        <p className="sheet-text wp-hint">
          A Mac dynamic wallpaper (.heic) comes in with <code>npm run wallpaper -- &lt;link&gt;</code> on the server, from a dynamicwallpaper.club page or a .heic file.
        </p>
        {error && <p className="sheet-error">{error}</p>}
        <div className="sheet-actions">
          <button type="button" className="pill pill-dark" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
      {viewing && dynamics[viewing] && (
        <ScheduleSheet
          name={viewing}
          dynamic={dynamics[viewing]}
          place={place}
          following={following}
          active={chosen === viewing}
          onChoose={edit.enabled && !busy ? () => run({ op: "choose", name: viewing }, () => setViewing(null)) : null}
          onClose={() => setViewing(null)}
        />
      )}
      {dialog}
    </Sheet>
  );
}

// One wallpaper: its frames side by side, a name, and × for one added from
// links. The one on screen wears a ring. A wallpaper from a .heic is removed
// from dashboard.yaml by hand, with its folder. One that `opens` something
// answers a click even while it is on screen.
function Choice({ name, detail, active, disabled, opens = false, onChoose, onRemove, children }: { name: string; detail?: string; active: boolean; disabled: boolean; opens?: boolean; onChoose: () => void; onRemove?: () => void; children: ReactNode }) {
  return (
    <li className={`wp-choice${active ? " is-active" : ""}`}>
      <button type="button" className="wp-pick" aria-pressed={active} aria-haspopup={opens ? "dialog" : undefined} disabled={disabled} onClick={() => (opens || !active) && onChoose()}>
        <span className="wp-thumb">{children}</span>
        <span className="wp-name">
          {name}
          {detail && <span className="wp-detail"> · {detail}</span>}
        </span>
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
