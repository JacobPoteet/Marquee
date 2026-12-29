import type { Provider, Providers } from "../widgets/provider.ts";
import { catalogOf } from "../widgets/catalog.ts";
import { features } from "./features.ts";

// .env.example, written by `npm run schema` from the same lists the app asks
// for keys by, so a new key is never in one and not the other.

const HEAD = `# Copy to .env. Marquee reads it at startup and again whenever it changes, and
# config/dashboard.yaml names each value as \${NAME}. Secrets live here, never
# in the YAML. The app writes this file for you: Settings, Setup.
#
# npm run schema writes .env.example. Change the lists it comes from: a
# widget's keys in its provider.ts, and the rest in src/server/features.ts.
PORT=3000
HOST=0.0.0.0
# MARQUEE_CONFIG=config/dashboard.yaml
# While you are building the wall: 1 lets every browser edit with no code.
# It overrides MARQUEE_EDIT_CODE, so remove it once the wall is built.
# MARQUEE_EDIT_OPEN=
# Where Day One's command line tool is, when it is not on the PATH, for writing
# on the daily page.
# MARQUEE_DAYONE=C:\\Tools\\dayone.exe
# Where Claude Code is, when it is not on the PATH, for correcting what you
# write there.
# MARQUEE_CLAUDE=C:\\Tools\\claude.exe
`;

export function envExample(providers: Providers): string {
  const parts = features.map(({ env, used, from }) => `${comment(`${used}. ${from}`)}# ${env}=\n`);
  for (const [type, provider] of Object.entries(providers) as [string, Provider][]) {
    for (const { env, named, from } of provider.keys ?? []) parts.push(`${comment(`${catalogOf(type)?.name ?? type}: ${from}`)}# ${env}${named ? "_HOME" : ""}=\n`);
  }
  return HEAD + parts.join("");
}

// Words wrapped at 78 columns, each line a comment.
function comment(text: string): string {
  const lines = [""];
  for (const word of text.split(" ")) {
    if (lines.at(-1)!.length + word.length > 75) lines.push("");
    lines[lines.length - 1] += `${lines.at(-1) ? " " : ""}${word}`;
  }
  return lines.map((line) => `# ${line}\n`).join("");
}
