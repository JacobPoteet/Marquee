// What the desktop app tells the engine about a window that crashed or an
// engine that died, since only the engine keeps and files errors. No zod here:
// the desktop app's bundle has none.
export type DeskReport = { kind: "engine" | "window"; name: string; message: string };

// The exit code of an engine that has already kept its own crash.
export const REPORTED = 70;
