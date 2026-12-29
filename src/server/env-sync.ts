import { parseEnv } from "node:util";

// Writing .env a value at a time: for tools/sync-env.ts, and for a key pasted
// into the app (env-file.ts).

// Settings that belong to one copy of Marquee: where it listens, where its
// files sit, and who may edit. The open edit gate above all must not follow a
// checkout onto the wall.
const OWN = new Set(["PORT", "HOST"]);
const own = (name: string) => OWN.has(name) || (name.startsWith("MARQUEE_") && name !== "MARQUEE_EDIT_CODE");

export type EnvSync = { text: string; added: string[]; changed: string[]; kept: string[]; extra: string[] };

// `to` with every value set in `from`, for tools/sync-env.ts. Comments, order
// and names only `to` has stay as they are. `kept` lists the names left alone
// because they belong to one copy, and `extra` those only `to` has. A name set
// to nothing in `from` is skipped, so a blank never wipes a working key.
export function syncEnv(from: string, to: string): EnvSync {
  const source = parseEnv(from.replace(/^\uFEFF/, ""));
  const before = to.replace(/^\uFEFF/, "");
  const target = parseEnv(before);
  const eol = before.includes("\r\n") ? "\r\n" : "\n";
  const lines = before.split(/\r?\n/);
  const result: Omit<EnvSync, "text"> = { added: [], changed: [], kept: [], extra: Object.keys(target).filter((name) => !(name in source)) };

  for (const [name, value] of Object.entries(source)) {
    if (own(name)) {
      if (target[name] !== value) result.kept.push(name);
      continue;
    }
    if (!value || target[name] === value) continue;
    put(lines, name, value);
    (name in target ? result.changed : result.added).push(name);
  }

  const text = lines.join(eol);
  // Read it back, so a value this could not write cleanly stops the sync.
  const after = parseEnv(text);
  const written = new Set([...result.added, ...result.changed]);
  for (const name of Object.keys({ ...target, ...after })) {
    if (after[name] !== (written.has(name) ? source[name] : target[name])) throw new Error(`Could not write ${name} cleanly, so nothing was changed. Copy it by hand.`);
  }
  return { text, ...result };
}

// `text` with one value set, every other line as it was. Throws when the
// value cannot be written so that it reads back the same.
export function setEnv(text: string, name: string, value: string): string {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  put(lines, name, value);
  const out = lines.join(eol);
  const [before, after] = [parseEnv(text.replace(/^\uFEFF/, "")), parseEnv(out)];
  for (const each of new Set([name, ...Object.keys(before), ...Object.keys(after)])) {
    if (after[each] !== (each === name ? value : before[each])) throw new Error(`Could not write ${name} cleanly, so nothing was changed`);
  }
  return out;
}

// The last line wins when a name is set twice. A name with no live line takes
// the place of its commented-out one.
function put(lines: string[], name: string, value: string): void {
  const line = write(name, value);
  const live = lines.findLastIndex((text) => assigns(text, name));
  const at = live >= 0 ? live : lines.findIndex((text) => assigns(text.replace(/^\s*#\s*/, ""), name));
  if (at >= 0) lines[at] = line;
  else if (lines.at(-1) === "") lines.splice(-1, 0, line);
  else lines.push(line);
}

const assigns = (line: string, name: string) => new RegExp(`^\\s*(export\\s+)?${name}\\s*=`).test(line);

function write(name: string, value: string): string {
  if (/^[\w./:@%+=,!~-]+$/.test(value)) return `${name}=${value}`;
  // Double quotes would turn \n into a line break.
  const quote = ["'", '"', "`"].find((mark) => !value.includes(mark) && !(mark === '"' && value.includes("\\"))) ?? "'";
  return `${name}=${quote}${value}${quote}`;
}
