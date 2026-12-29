import { execFile } from "node:child_process";

// Running another program's command line tool: Day One's (dayone.ts) and
// Claude Code (proofread.ts).

export type Ran = { error: (Error & { code?: unknown; killed?: boolean }) | null; stdout: string; stderr: string };
export type Options = { input?: string; timeout?: number; cwd?: string };

// What any such tool needs to find its files and the network. Marquee's own
// environment holds every key in .env, so nothing else goes along unless it
// is named in `also`.
const PASSED = /^(path|pathext|home|user|username|userprofile|appdata|localappdata|programdata|systemroot|systemdrive|windir|comspec|temp|tmp|tmpdir|lang|lc_.*|xdg_.*|dbus_session_bus_address|(https?|all|no)_proxy|ssl_cert_.*)$/i;

export function passEnv(env: NodeJS.ProcessEnv, also: RegExp): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([name]) => PASSED.test(name) || also.test(name)));
}

// Always answers. What went wrong is the caller's to put into words.
export function launch(program: string, args: string[], env: NodeJS.ProcessEnv, { input, timeout, cwd }: Options): Promise<Ran> {
  return new Promise((resolve) => {
    // The program may be a script, such as the stand-ins the tests use.
    const script = /\.[cm]?[jt]s$/.test(program);
    const child = execFile(
      script ? process.execPath : program,
      script ? [program, ...args] : args,
      { env: { ...env, ...(script ? { ELECTRON_RUN_AS_NODE: "1" } : {}) }, timeout, cwd, windowsHide: true, maxBuffer: 64 * 1024 * 1024 },
      (error, stdout, stderr) => resolve({ error, stdout, stderr }),
    );
    // A program that stops before it reads breaks the pipe; its exit says why.
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(input ?? "");
  });
}
