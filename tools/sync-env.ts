// Brings the installed app's .env in line with this checkout's, so both run on
// the same keys. Run it from the checkout. It prints names, never values, and
// `--check` only reports.
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { syncEnv } from "../src/server/env-sync.ts";

const checkout = process.cwd();
const home = process.env.MARQUEE_HOME ? resolve(process.env.MARQUEE_HOME) : join(process.env.APPDATA ?? "", "Marquee");
const from = join(checkout, ".env");
const to = join(home, ".env");
const check = process.argv.includes("--check");

for (const path of [from, to]) {
  if (!existsSync(path)) {
    console.error(`No ${path}. ${path === from ? "Run the init config task first." : "Install and open Marquee once first."}`);
    process.exit(1);
  }
}

try {
  const { text, added, changed, kept, extra } = syncEnv(readFileSync(from, "utf8"), readFileSync(to, "utf8"));
  const list = (label: string, names: string[]) => {
    if (names.length > 0) console.log(`${label}: ${names.join(", ")}`);
  };
  list(check ? "Would add" : "Added", added);
  list(check ? "Would change" : "Changed", changed);
  list("Left to each copy", kept);
  list("Only in the installed app", extra);
  if (added.length + changed.length === 0) {
    console.log("The installed .env already has this checkout's keys.");
  } else if (!check) {
    copyFileSync(to, `${to}.bak`);
    writeFileSync(to, text, "utf8");
    console.log(`Wrote ${to}. The old one is beside it as .env.bak.`);
    console.log("Quit Marquee from its tray icon and open it again to load the keys.");
  }
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}

// The dashboards are only compared: each wall is edited in place, and an older
// installed app refuses a widget type it does not know.
const boards = [checkout, home].map((dir) => join(dir, "config", "dashboard.yaml"));
if (boards.every((path) => existsSync(path))) {
  const [mine, installed] = boards.map((path) => readFileSync(path, "utf8").replaceAll("\r\n", "\n"));
  console.log(mine === installed ? "The two dashboard.yaml files match." : "The two dashboard.yaml files differ. This task leaves them alone.");
}
