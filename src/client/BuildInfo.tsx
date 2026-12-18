import { useEffect, useState } from "react";
import type { UpdateState } from "../shared/updates.ts";

export type Health = { version: string; build: string | null; built: string | null };

// Which Marquee the server runs, so you can tell an update landed: the
// version, the client build's hash, and when it was built. In the Windows
// app's own window, a refresh button beside it updates now.
export function BuildInfo() {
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
    <span className="wm-build">
      <span title={health.build ? `Build ${health.build}` : undefined}>{buildLine(health)}</span>
      <UpdateNow />
    </span>
  );
}

// Check for an update, and if there is one, download it, install it and
// restart. Only the Windows app's window has an updater to ask.
function UpdateNow() {
  const updates = typeof window === "undefined" ? undefined : window.marquee?.updates;
  const [state, setState] = useState<UpdateState | null>(null);
  const [pressed, setPressed] = useState(false);
  useEffect(() => {
    if (!updates) return;
    let live = true;
    void updates.state().then((first) => live && first && setState(first));
    const stop = updates.onChange(setState);
    return () => {
      live = false;
      stop();
    };
  }, [updates]);

  // "Up to date" or a failure shows for a while after a press, then goes.
  const settled = state?.kind === "current" || state?.kind === "error";
  useEffect(() => {
    if (!pressed || !settled) return;
    const id = setTimeout(() => setPressed(false), 8000);
    return () => clearTimeout(id);
  }, [pressed, settled]);

  if (!updates || !state) return null;
  const busy = state.kind === "checking" || state.kind === "downloading" || state.kind === "installing";
  const line = updateLine(state, pressed);
  return (
    <>
      <button
        type="button"
        className={`wm-update${busy ? " is-busy" : ""}`}
        disabled={state.kind === "off" || busy}
        title={state.kind === "off" ? state.reason : "Check for updates, and install one now"}
        aria-label="Check for updates, and install one now"
        onClick={() => {
          setPressed(true);
          void updates.now();
        }}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" />
          <path d="M19.5 4.5v4h-4" />
        </svg>
      </button>
      {line && (
        <span className={`wm-update-line${state.kind === "error" ? " is-error" : ""}`} role="status">
          {line}
        </span>
      )}
    </>
  );
}

// What the line beside the button says, or null for nothing. A finished
// check or a failure only shows after a press; the rest always shows.
export function updateLine(state: UpdateState, pressed: boolean): string | null {
  switch (state.kind) {
    case "checking":
      return pressed ? "Checking" : null;
    case "downloading":
      return `Downloading ${state.version}, ${state.percent}%`;
    case "ready":
      return `${state.version} is ready: press to restart`;
    case "installing":
      return `Restarting into ${state.version}`;
    case "current":
      return pressed ? "Up to date" : null;
    case "error":
      return pressed ? `No update: ${state.message.split("\n")[0]?.slice(0, 80)}` : null;
    default:
      return null;
  }
}

// "Marquee 0.2.1, build 1a2b3c4d, Dec 17, 2:15 PM", or "dev build" in dev.
export function buildLine({ version, build, built }: Health, locale?: string): string {
  if (!build) return `Marquee ${version}, dev build`;
  const when = built ? new Date(built).toLocaleString(locale, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : null;
  return [`Marquee ${version}`, `build ${build.slice(0, 8)}`, when].filter(Boolean).join(", ");
}
