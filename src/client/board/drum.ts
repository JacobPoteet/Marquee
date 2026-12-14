// The characters on a split-flap drum, in the order the drum turns.
// A flap only turns forward, so going from "B" to "A" runs the whole drum.
export const DRUM = " ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,:-/%$+&'!?#@";

export function toFlapChar(char: string): string {
  return char.toUpperCase();
}

// The characters a flap shows on its way from `from` to `to`, ending with `to`.
// Long trips are sampled down to `maxSteps` so a full turn still lands in under
// a second. A character the drum lacks skips straight to the end.
export function drumPath(from: string, to: string, maxSteps = 10): string[] {
  const a = toFlapChar(from);
  const b = toFlapChar(to);
  if (a === b) return [];
  const start = DRUM.indexOf(a);
  const end = DRUM.indexOf(b);
  if (start < 0 || end < 0) return [b];

  const path: string[] = [];
  for (let i = (start + 1) % DRUM.length; ; i = (i + 1) % DRUM.length) {
    path.push(DRUM[i]!);
    if (i === end) break;
  }
  if (path.length <= maxSteps) return path;

  const sampled: string[] = [];
  for (let step = 1; step < maxSteps; step++) {
    sampled.push(path[Math.floor((step * (path.length - 1)) / maxSteps)]!);
  }
  sampled.push(b);
  return sampled;
}
