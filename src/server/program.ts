import { execFile, spawn } from "node:child_process";
import { homedir } from "node:os";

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

// The program may be a script, such as the stand-ins the tests use.
const isScript = (program: string) => /\.[cm]?[jt]s$/.test(program);
const runs = (program: string, args: string[]): [string, string[]] => (isScript(program) ? [process.execPath, [program, ...args]] : [program, args]);
const envOf = (program: string, env: NodeJS.ProcessEnv) => (isScript(program) ? { ...env, ELECTRON_RUN_AS_NODE: "1" } : env);

// Always answers. What went wrong is the caller's to put into words.
export function launch(program: string, args: string[], env: NodeJS.ProcessEnv, { input, timeout, cwd }: Options): Promise<Ran> {
  return new Promise((resolve) => {
    const child = execFile(
      ...runs(program, args),
      { env: envOf(program, env), timeout, cwd, windowsHide: true, maxBuffer: 64 * 1024 * 1024 },
      (error, stdout, stderr) => resolve({ error, stdout, stderr }),
    );
    // A program that stops before it reads breaks the pipe; its exit says why.
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(input ?? "");
  });
}

// The line that has Windows open a terminal of its own and run a program in
// it. The window stays once the program ends, so what it said can be read.
export function terminalLine(title: string, program: string, args: string[]): string {
  const [file, rest] = runs(program, args);
  return `/d /s /c "start "${title}" cmd /d /s /k "${[file, ...rest].map((part) => `"${part}"`).join(" ")}""`;
}

// For a program that needs someone to answer it. False where Marquee knows no
// terminal to open.
export function openTerminal(title: string, program: string, args: string[], env: NodeJS.ProcessEnv): Promise<boolean> {
  if (process.platform !== "win32") return Promise.resolve(false);
  return new Promise((resolve) => {
    const child = spawn(env.ComSpec ?? env.COMSPEC ?? "cmd.exe", [terminalLine(title, program, args)], { env: envOf(program, env), cwd: homedir(), windowsVerbatimArguments: true, windowsHide: true, stdio: "ignore" });
    child.on("error", () => resolve(false));
    child.on("exit", (code) => resolve(code === 0));
  });
}
