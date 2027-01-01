// Prints the errors Marquee has kept, with the message and stack its public
// issues leave out. `npm run fault` lists them, `npm run fault 1a2b3c4d` shows
// one. Reads the installed app's, or those in MARQUEE_HOME.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Entry } from "../src/server/faults.ts";

const home = process.env.MARQUEE_HOME ? resolve(process.env.MARQUEE_HOME) : join(process.env.APPDATA ?? "", "Marquee");
const path = join(home, "config", "faults.json");
const id = process.argv[2];

if (!existsSync(path)) {
  console.log(`No errors kept: there is no ${path}.`);
} else {
  const { faults } = JSON.parse(readFileSync(path, "utf8")) as { faults: Record<string, Entry> };
  if (!id) {
    for (const [key, seen] of Object.entries(faults).sort(([, a], [, b]) => b.lastSeen.localeCompare(a.lastSeen))) {
      console.log(`${key}  ${String(seen.count).padStart(4)}x  ${seen.lastSeen.slice(0, 16)}  v${seen.lastVersion}  ${seen.issue ? `#${seen.issue}` : "no issue"}  ${seen.name} (${seen.place}): ${seen.message.slice(0, 100)}`);
    }
  } else if (faults[id]) {
    const { stack, ...facts } = faults[id];
    for (const [name, value] of Object.entries(facts)) console.log(`${name.padEnd(13)} ${value ?? ""}`);
    console.log(`\n${stack.map((frame) => `  ${frame}`).join("\n")}`);
  } else {
    console.error(`No error ${id} in ${path}.`);
    process.exit(1);
  }
}
