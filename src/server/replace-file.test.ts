import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { replaceFile } from "./replace-file.ts";

const folder = () => mkdtempSync(join(tmpdir(), "marquee-replace-"));

describe("replaceFile", () => {
  it("makes a file or replaces one, and leaves nothing beside it", async () => {
    const dir = folder();
    const path = join(dir, "habits.json");
    await replaceFile(path, "one");
    await replaceFile(path, "two");
    expect(readFileSync(path, "utf8")).toBe("two");
    expect(readdirSync(dir)).toEqual(["habits.json"]);
  });

  it("leaves the old file whole when it cannot be replaced", async () => {
    const dir = folder();
    // A folder stands where the file should go.
    await mkdir(join(dir, "taken"));
    writeFileSync(join(dir, "taken", "inside"), "kept");
    await expect(replaceFile(join(dir, "taken"), "new")).rejects.toThrow();
    expect(readdirSync(dir)).toEqual(["taken"]);
    expect(readFileSync(join(dir, "taken", "inside"), "utf8")).toBe("kept");
  });
});
