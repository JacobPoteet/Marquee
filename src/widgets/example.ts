import { readFileSync } from "node:fs";

// For tests: config.example/dashboard.yaml with one commented-out widget
// block turned back on. A widget whose example needs secrets ships commented
// out, so a fresh install that falls back to the example still loads.
export function exampleWithWidget(type: string): string {
  const lines = readFileSync(new URL("../../config.example/dashboard.yaml", import.meta.url), "utf8").split(/\r?\n/);
  const start = lines.findIndex((line) => line === `      # - type: ${type}`);
  if (start < 0) throw new Error(`No commented ${type} block in config.example`);
  for (let i = start; i < lines.length; i++) {
    const line = lines[i]!;
    if (i > start && !line.startsWith("      #   ")) break;
    lines[i] = `      ${line.slice("      # ".length)}`;
  }
  return lines.join("\n");
}
