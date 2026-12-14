import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listPhotos, readPhoto } from "./backgrounds.ts";

let root: string;
let folder: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "marquee-bg-"));
  folder = join(root, "photos");
  await mkdir(folder);
  await writeFile(join(folder, "valley.jpg"), "jpg");
  await writeFile(join(folder, "Coast.WEBP"), "webp");
  await writeFile(join(folder, "notes.txt"), "not a photo");
  await writeFile(join(root, "secret.jpg"), "outside the folder");
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("listPhotos", () => {
  it("lists only image files, sorted", async () => {
    expect(await listPhotos(folder)).toEqual(["Coast.WEBP", "valley.jpg"]);
  });

  it("lists nothing for a missing folder", async () => {
    expect(await listPhotos(join(root, "missing"))).toEqual([]);
  });
});

describe("readPhoto", () => {
  it("serves a listed photo with its type", async () => {
    const photo = await readPhoto(folder, "valley.jpg");
    expect(photo?.type).toBe("image/jpeg");
    expect(Buffer.from(photo!.body).toString()).toBe("jpg");
  });

  it("refuses names that leave the folder", async () => {
    expect(await readPhoto(folder, "../secret.jpg")).toBeNull();
    expect(await readPhoto(folder, join(root, "secret.jpg"))).toBeNull();
  });

  it("refuses files that are not photos", async () => {
    expect(await readPhoto(folder, "notes.txt")).toBeNull();
  });
});
