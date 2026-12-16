import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { EditApi } from "../client/useEdit.ts";

// The pieces every widget that edits dashboard.yaml from the wall shares: a
// modal sheet, and the edit code prompt that comes before the first change.

// Sent on window with a tile's index as `detail`, to open the editor the
// tile draws itself, such as the bookmarks' edit mode.
export const EDIT_TILE = "marquee:edit-tile";

export function Sheet({ children, onClose, label }: { children: ReactNode; onClose: () => void; label: string }) {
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

export function UnlockDialog({ unlock, onClose }: { unlock: EditApi["unlock"]; onClose: (unlocked: boolean) => void }) {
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

// `gated(action)` runs the action once this browser is unlocked, asking for
// the edit code first if it is not. Render `dialog` somewhere in the view.
export function useUnlock(edit: EditApi): { gated: (action: () => void) => void; dialog: ReactNode } {
  const [asking, setAsking] = useState(false);
  const pending = useRef<(() => void) | null>(null);

  const gated = useCallback(
    (action: () => void) => {
      if (!edit.enabled) return;
      if (edit.unlocked) return action();
      pending.current = action;
      setAsking(true);
    },
    [edit.enabled, edit.unlocked],
  );

  const dialog = asking ? (
    <UnlockDialog
      unlock={edit.unlock}
      onClose={(unlocked) => {
        setAsking(false);
        const action = pending.current;
        pending.current = null;
        if (unlocked && action) action();
      }}
    />
  ) : null;

  return { gated, dialog };
}
