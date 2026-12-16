import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

// Where Marquee keeps your files, apart from where its code lives.
//
// root: the install. package.json, dist/client and config.example/ sit here.
//   From a checkout it is the repo; in the desktop app it is the app's folder,
//   which an update replaces.
// home: your files. config/dashboard.yaml, .env, wallpapers and photos.
//   From a checkout it is the folder you start in, as before; the desktop app
//   passes %APPDATA%\Marquee in MARQUEE_HOME, so an update never touches it.

export type Env = Record<string, string | undefined>;

export function resolveHome(env: Env, cwd: string): string {
  return resolve(cwd, env.MARQUEE_HOME ?? ".");
}

export type ConfigChoice = { path: string; example: boolean };

// MARQUEE_CONFIG when set (relative to home), then your own
// config/dashboard.yaml, then the tracked example.
export function pickConfig(home: string, root: string, env: Env): ConfigChoice {
  if (env.MARQUEE_CONFIG) return { path: resolve(home, env.MARQUEE_CONFIG), example: false };
  const own = join(home, "config", "dashboard.yaml");
  if (existsSync(own)) return { path: own, example: false };
  return { path: join(root, "config.example", "dashboard.yaml"), example: true };
}

// First run of the desktop app: copy the example dashboard and .env into home,
// so the wall can be edited at once and the files sit where the tray's "Open
// config folder" finds them. Never overwrites a file that exists.
export function seedHome(home: string, root: string): string[] {
  const made: string[] = [];
  const config = join(home, "config", "dashboard.yaml");
  if (!existsSync(config)) {
    mkdirSync(join(home, "config"), { recursive: true });
    copyFileSync(join(root, "config.example", "dashboard.yaml"), config);
    made.push(config);
  }
  const env = join(home, ".env");
  const example = join(root, ".env.example");
  if (!existsSync(env) && existsSync(example)) {
    writeFileSync(env, desktopEnv(readFileSync(example, "utf8")), "utf8");
    made.push(env);
  }
  return made;
}

// The example .env sets PORT and HOST for a server. The desktop app picks its
// own, so those lines start commented out, under a note on what they change.
export function desktopEnv(example: string): string {
  const note = [
    "# The desktop app listens on this machine only (127.0.0.1) and lets its own",
    "# window edit with no code. Set HOST=0.0.0.0 to let other screens on your",
    "# network open the wall too; they need MARQUEE_EDIT_CODE to edit.",
  ];
  const lines = example.split(/\r?\n/).map((line) => (/^(PORT|HOST)=/.test(line) ? `# ${line}` : line));
  const at = lines.findIndex((line) => /^# (PORT|HOST)=/.test(line));
  if (at >= 0) lines.splice(at, 0, ...note);
  return lines.join("\n");
}
