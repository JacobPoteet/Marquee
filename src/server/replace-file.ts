import { randomBytes } from "node:crypto";
import { realpath, rename, rm, stat, writeFile } from "node:fs/promises";

// Writes a file beside its place and then moves it in, so a power cut leaves
// the old file or the new one and never half of either.

// Windows refuses the move for a moment while a virus scan, a sync client or
// an editor has the file open.
const BUSY = new Set(["EPERM", "EACCES", "EBUSY"]);
const WAITS_MS = [20, 60, 150, 400];

export async function replaceFile(path: string, text: string): Promise<void> {
  // A link stays a link: the file it leads to is the one replaced.
  const target = await realpath(path).catch(() => path);
  const mode = await stat(target).then((file) => file.mode, () => undefined);
  const beside = `${target}.${randomBytes(4).toString("hex")}.new`;
  try {
    await writeFile(beside, text, { encoding: "utf8", ...(mode === undefined ? {} : { mode }) });
    for (const wait of [...WAITS_MS, null]) {
      try {
        return await rename(beside, target);
      } catch (error) {
        if (wait === null || !BUSY.has((error as NodeJS.ErrnoException).code ?? "")) throw error;
        await new Promise((resolve) => setTimeout(resolve, wait));
      }
    }
  } finally {
    await rm(beside, { force: true });
  }
}
