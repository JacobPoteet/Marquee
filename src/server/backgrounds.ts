import { readdir, readFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { manifestSchema, type Manifest } from "../shared/wallpaper.ts";

// Background photos come from a folder on the server. The client asks for the
// list, then loads each photo by name through /api/backgrounds/:name.

const types: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".avif": "image/avif",
};

// Photo file names in the folder, sorted. A missing folder lists nothing.
export async function listPhotos(folder: string): Promise<string[]> {
  let names: string[];
  try {
    names = await readdir(folder);
  } catch {
    return [];
  }
  return names.filter((name) => extname(name).toLowerCase() in types).sort();
}

// The bytes and type of one photo, or null. Only a plain name that the folder
// listing contains is served, so `../` and absolute paths never escape it.
export async function readPhoto(folder: string, name: string): Promise<{ body: Uint8Array<ArrayBuffer>; type: string } | null> {
  if (name !== basename(name)) return null;
  const photos = await listPhotos(folder);
  if (!photos.includes(name)) return null;
  const type = types[extname(name).toLowerCase()];
  if (!type) return null;
  return { body: new Uint8Array(await readFile(join(folder, name))), type };
}

// A dynamic wallpaper's wallpaper.json, or null when it is missing or wrong.
// Every frame it names must be a photo in the folder.
export async function readManifest(folder: string): Promise<Manifest | null> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(join(folder, "wallpaper.json"), "utf8"));
  } catch {
    return null;
  }
  const manifest = manifestSchema.safeParse(parsed);
  if (!manifest.success) return null;
  const photos = await listPhotos(folder);
  return manifest.data.frames.every((frame) => photos.includes(frame.file) && (!frame.thumb || photos.includes(frame.thumb))) ? manifest.data : null;
}
