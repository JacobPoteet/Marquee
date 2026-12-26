import { useRef, useState } from "react";
import type { EditApi } from "../useEdit.ts";
import { useUnlock } from "../../widgets/EditSheet.tsx";

// Picks an EPUB from this machine and sends it to the server, which keeps it
// only if it holds dated passages. `onBook` runs once it has.
export function BookButton({ edit, onBook, label, className = "pill pill-dark" }: { edit: EditApi; onBook: () => void; label: string; className?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { gated, dialog } = useUnlock(edit);
  if (!edit.enabled) return null;
  const send = async (file: File) => {
    setBusy(true);
    setProblem(null);
    const error = await edit.sendBook(file);
    setBusy(false);
    setProblem(error);
    if (!error) onBook();
  };
  return (
    <span className="dp-book">
      <input
        ref={input}
        type="file"
        accept=".epub,application/epub+zip"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          // The same file again, after fixing it, still counts as a change.
          event.target.value = "";
          if (file) void send(file);
        }}
      />
      <button type="button" className={className} disabled={busy} onClick={() => gated(() => input.current?.click())}>
        {busy ? "Reading the book" : label}
      </button>
      {problem && (
        <span className="sheet-error" role="alert">
          {problem}.
        </span>
      )}
      {dialog}
    </span>
  );
}
