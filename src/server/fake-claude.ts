import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Stands in for Claude Code in tests, and in a browser with
// MARQUEE_CLAUDE=src/server/fake-claude.ts and CLAUDE_CONFIG_DIR set to a
// scratch folder. It mends the few slips below and answers in the real
// program's shape. fake-claude.json in that folder holds what to pretend:
// `signedOut` until `auth login`, `slow` in ms, and `says` for an answer of its
// own. It notes what it was asked in fake-claude-asked.json.

type Pretend = { signedOut?: boolean; slow?: number; says?: string };

const SLIPS: [RegExp, string][] = [
  [/\bcofee\b/g, "coffee"],
  [/\bi\b/g, "I"],
  [/\bgo to the\b/g, "went to the"],
  [/\bis already\b/g, "was already"],
  [/\bteh\b/g, "the"],
  [/\bTheir going\b/g, "They’re going"],
  [/\bmore time then\b/g, "more time than"],
  [/\balot\b/g, "a lot"],
  [/\btommorow\b/g, "tomorrow"],
  [/\bthe the\b/g, "the"],
];

const folder = process.env.CLAUDE_CONFIG_DIR!;
const pretend = read();
const args = process.argv.slice(2);

if (args[0] === "auth" && args[1] === "login") {
  writeFileSync(join(folder, "fake-claude.json"), JSON.stringify({ ...pretend, signedOut: false }));
  process.stdout.write("Login successful.\n");
} else if (args[0] === "auth") {
  process.stdout.write(`${JSON.stringify({ loggedIn: !pretend.signedOut })}\n`);
  process.exitCode = pretend.signedOut ? 1 : 0;
} else {
  const input = readFileSync(0, "utf8");
  writeFileSync(join(folder, "fake-claude-asked.json"), JSON.stringify({ args, input, keys: Object.keys(process.env) }));
  setTimeout(() => {
    if (pretend.signedOut) return say("Failed to authenticate: this login reached its time limit and cannot be renewed. Run `claude auth login` to sign in again", true);
    const entry = /^<entry>\n(.*)\n<\/entry>\n$/s.exec(input)![1]!;
    say(pretend.says ?? SLIPS.reduce((text, [slip, right]) => text.replace(slip, right), entry));
  }, pretend.slow ?? 0);
}

function read(): Pretend {
  try {
    return JSON.parse(readFileSync(join(folder, "fake-claude.json"), "utf8")) as Pretend;
  } catch {
    return {};
  }
}

function say(result: string, wrong = false): void {
  process.stdout.write(`${JSON.stringify({ type: "result", subtype: "success", is_error: wrong, result })}\n`);
  process.exitCode = wrong ? 1 : 0;
}
