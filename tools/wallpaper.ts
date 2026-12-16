// Turns a Mac dynamic wallpaper (.heic) into one Marquee can show.
//
//   npm run wallpaper -- https://dynamicwallpaper.club/wallpaper/gpf7f97jk3b
//   npm run wallpaper -- "C:\Downloads\Fuji.heic" --name Fuji
//
// Takes a dynamicwallpaper.club page, a link to a .heic, or a .heic on disk.
// Browsers cannot draw HEIC, so this decodes every frame to a JPEG in
// config/wallpapers/<name>/, writes wallpaper.json with each frame's place in
// the sun's day, and adds the wallpaper to config/dashboard.yaml, which the
// running wall picks up at once. The frames stay out of git with config/.

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { parse } from "yaml";
import jpeg from "jpeg-js";
import libheifModule from "libheif-js/wasm-bundle.js";
import { configSchema } from "../src/shared/schema.ts";
import { phaseOfAltitude } from "../src/shared/sun.ts";
import type { Manifest } from "../src/shared/wallpaper.ts";
import { addFolderWallpaper } from "../src/server/wallpapers.ts";

// Frames bigger than a 4K screen only cost memory on the wall.
const MAX_SIDE = 3840;
const THUMB_SIDE = 480;
const thumbOf = (file: string) => file.replace(/\.jpg$/, "-thumb.jpg");

const { values, positionals } = parseArgs({ allowPositionals: true, options: { name: { type: "string" } } });
const source = positionals[0];
if (!source) {
  console.error("Usage: npm run wallpaper -- <dynamicwallpaper.club page | .heic link | .heic file> [--name Name]");
  process.exit(1);
}

const configPath = resolve(process.env.MARQUEE_CONFIG ?? "config/dashboard.yaml");
if (!existsSync(configPath)) {
  console.error(`No ${relative(process.cwd(), configPath)}. Run tools/init-config.ps1 first, or set MARQUEE_CONFIG.`);
  process.exit(1);
}

const { bytes, title } = await load(source);
const name = (values.name ?? title).trim();
if (!name) {
  console.error("Name the wallpaper with --name");
  process.exit(1);
}

const plan = framesOf(bytes);
console.log(`${name}: ${plan.count} frames, ${plan.mode} mode`);

const folderName = slug(name);
const folder = join(dirname(configPath), "wallpapers", folderName);
await mkdir(folder, { recursive: true });

const frames = await decode(bytes);
const files: string[] = [];
for (const [i, frame] of frames.entries()) {
  const file = `${String(i).padStart(2, "0")}.jpg`;
  const { width, height, data } = await frame();
  const small = shrink(data, width, height, MAX_SIDE);
  await writeFile(join(folder, file), jpeg.encode({ data: small.data, width: small.width, height: small.height }, 85).data);
  // A small copy for the wallpaper sheet, which shows every frame at once.
  const thumb = shrink(small.data, small.width, small.height, THUMB_SIDE);
  await writeFile(join(folder, thumbOf(file)), jpeg.encode({ data: thumb.data, width: thumb.width, height: thumb.height }, 80).data);
  files.push(file);
  console.log(`  ${file}  ${small.width}x${small.height}  at ${(plan.phases[i]! * 24).toFixed(1)}h of the sun's day`);
}

const manifest: Manifest = {
  frames: files.map((file, i) => ({ file, thumb: thumbOf(file), phase: plan.phases[i] ?? 0.5 })),
  light: plan.light,
  dark: plan.dark,
  source,
};
await writeFile(join(folder, "wallpaper.json"), JSON.stringify(manifest, null, 2) + "\n");

const text = await readFile(configPath, "utf8");
const result = addFolderWallpaper(text, name, `wallpapers/${folderName}`);
if (!result.ok) {
  console.error(`Frames are in ${folder}, but dashboard.yaml was left alone: ${result.error}`);
  process.exit(1);
}
const checked = configSchema.safeParse(parse(result.text));
if (!checked.success) {
  console.error(`Frames are in ${folder}, but the new dashboard.yaml would not load: ${checked.error.issues[0]?.message}`);
  process.exit(1);
}
await writeFile(configPath, result.text);
console.log(`Added ${name} to ${relative(process.cwd(), configPath)} and put it on the wall.`);

// The .heic's bytes, and a name for it: the page's title, or the file's.
async function load(from: string): Promise<{ bytes: Uint8Array; title: string }> {
  if (!/^https?:\/\//.test(from)) {
    return { bytes: new Uint8Array(await readFile(from)), title: titleOf(from) };
  }
  if (/dynamicwallpaper\.club\/wallpaper\//.test(from)) {
    const page = await (await fetch(from)).text();
    const link = /https:(?:\\u002F|\/)[^"']*?\.heic[^"']*/.exec(page)?.[0]?.replace(/\\u002F/g, "/");
    if (!link) throw new Error("No .heic link on that page");
    const pageTitle = /<title>([^<]*?)\s+-\s+Dynamic Wallpaper/.exec(page)?.[1] ?? titleOf(decodeURIComponent(link.split("?")[0]!));
    console.log(`Downloading ${pageTitle} from dynamicwallpaper.club`);
    return { bytes: await download(link), title: pageTitle };
  }
  return { bytes: await download(from), title: titleOf(decodeURIComponent(new URL(from).pathname)) };
}

async function download(link: string): Promise<Uint8Array> {
  const response = await fetch(link);
  if (!response.ok) throw new Error(`${link} answered ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

function titleOf(path: string): string {
  return (path.split(/[\\/]/).pop() ?? "").replace(/\.heic$/i, "").replace(/%2F/gi, "/").split("/").pop() ?? "";
}

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "wallpaper";
}

// Where each frame sits in the sun's day, and the frames a Mac shows in its
// light and dark appearance, from the XMP Apple writes into the file:
// apple_desktop:h24 (frames by clock time), apple_desktop:solar (by the
// sun's altitude and azimuth) or apple_desktop:apr (light and dark only).
type Plan = { count: number; mode: string; phases: number[]; light: number; dark: number | null };

function framesOf(file: Uint8Array): Plan {
  const xmp = Buffer.from(file).toString("latin1");
  const read = (key: string): unknown => {
    const found = new RegExp(`apple_desktop:${key}(?:="|>)([A-Za-z0-9+/=]+)`).exec(xmp);
    return found ? readPlist(Buffer.from(found[1]!, "base64")) : undefined;
  };
  type Appearance = { l?: number; d?: number };
  const h24 = read("h24") as { ti?: { t: number; i: number }[]; ap?: Appearance } | undefined;
  const solar = read("solar") as { si?: { a: number; z: number; i: number }[]; ap?: Appearance } | undefined;
  const apr = read("apr") as Appearance | undefined;

  const placed = new Map<number, number>();
  let mode = "single";
  let appearance: Appearance | undefined = apr;
  if (h24?.ti) {
    mode = "time";
    for (const { t, i } of h24.ti) placed.set(i, ((t % 1) + 1) % 1);
    appearance = h24.ap ?? appearance;
  } else if (solar?.si) {
    mode = "sun";
    for (const { a, z, i } of solar.si) placed.set(i, phaseOfAltitude(a, z));
    appearance = solar.ap ?? appearance;
  } else if (apr) {
    mode = "light and dark";
    if (apr.l !== undefined) placed.set(apr.l, 0.25);
    if (apr.d !== undefined) placed.set(apr.d, 0.75);
  }
  const count = placed.size === 0 ? 1 : Math.max(...placed.keys()) + 1;
  const phases = Array.from({ length: count }, (_, i) => placed.get(i) ?? 0.5);
  // Without Apple's choice, the frame nearest noon is light and nearest midnight dark.
  const nearest = (target: number) => phases.reduce((best, phase, i) => (Math.abs(phase - target) < Math.abs(phases[best]! - target) ? i : best), 0);
  const light = appearance?.l ?? nearest(0.5);
  const dark = appearance?.d ?? (count > 1 ? nearest(0) : null);
  return { count, mode, phases, light, dark };
}

// Every top-level image in the file, each decoded only when asked, so a
// 6K-square, eight-frame wallpaper holds one frame in memory at a time.
type Pixels = { width: number; height: number; data: Uint8ClampedArray };

async function decode(file: Uint8Array): Promise<(() => Promise<Pixels>)[]> {
  const loaded = libheifModule as LibHeif | (() => Promise<LibHeif>);
  const libheif = typeof loaded === "function" ? await loaded() : loaded;
  // Mac wallpapers are tiled into more pieces than libheif's default limit
  // of 1000 items allows, and one with many frames holds more than the
  // default 100 properties in its ipco box. In heif_security_limits,
  // max_items sits at byte 28 and max_children_per_box at byte 60.
  const limits = libheif._heif_get_global_security_limits();
  libheif.HEAPU32[limits / 4 + 7] = 100_000;
  libheif.HEAPU32[limits / 4 + 15] = 100_000;
  const images = new libheif.HeifDecoder().decode(file);
  if (images.length === 0) throw new Error("libheif found no images in that file");
  return images.map((image: HeifImage) => async () => {
    const width = image.get_width();
    const height = image.get_height();
    const data = new Uint8ClampedArray(width * height * 4);
    await new Promise<void>((done, fail) => image.display({ data, width, height }, (shown: unknown) => (shown ? done() : fail(new Error("A frame would not decode")))));
    image.free();
    return { width, height, data };
  });
}

type LibHeif = {
  HEAPU32: Uint32Array;
  _heif_get_global_security_limits(): number;
  HeifDecoder: new () => { decode(file: Uint8Array): HeifImage[] };
};

type HeifImage = {
  get_width(): number;
  get_height(): number;
  display(target: { data: Uint8ClampedArray; width: number; height: number }, done: (shown: unknown) => void): void;
  free(): void;
};

// Shrinks to `side` on the long side by averaging the pixels each new one
// covers, which keeps a downscaled photo smooth.
function shrink(data: Uint8ClampedArray | Uint8Array, width: number, height: number, side: number): { width: number; height: number; data: Uint8Array } {
  const scale = Math.min(1, side / Math.max(width, height));
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);
  if (scale === 1) return { width, height, data: new Uint8Array(data.buffer) };
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y / scale);
    const y1 = Math.min(height, Math.floor((y + 1) / scale));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x / scale);
      const x1 = Math.min(width, Math.floor((x + 1) / scale));
      let r = 0, g = 0, b = 0, n = 0;
      for (let sy = y0; sy < y1; sy++) {
        let i = (sy * width + x0) * 4;
        for (let sx = x0; sx < x1; sx++, i += 4) {
          r += data[i]!;
          g += data[i + 1]!;
          b += data[i + 2]!;
          n++;
        }
      }
      const o = (y * w + x) * 4;
      out[o] = r / n;
      out[o + 1] = g / n;
      out[o + 2] = b / n;
      out[o + 3] = 255;
    }
  }
  return { width: w, height: h, data: out };
}

// Enough of Apple's binary property list (bplist00) for the wallpaper
// metadata: dictionaries, arrays, integers, reals, strings and booleans.
function readPlist(buf: Buffer): unknown {
  if (buf.toString("latin1", 0, 8) !== "bplist00") throw new Error("Not a binary plist");
  const trailer = buf.length - 32;
  const offsetSize = buf[trailer + 6]!;
  const refSize = buf[trailer + 7]!;
  const top = Number(buf.readBigUInt64BE(trailer + 16));
  const table = Number(buf.readBigUInt64BE(trailer + 24));
  const uint = (at: number, size: number) => {
    let value = 0;
    for (let i = 0; i < size; i++) value = value * 256 + buf[at + i]!;
    return value;
  };
  const object = (ref: number): unknown => {
    let at = uint(table + ref * offsetSize, offsetSize);
    const marker = buf[at]!;
    const kind = marker >> 4;
    let count = marker & 0xf;
    at++;
    if ((kind === 0x5 || kind === 0x6 || kind === 0xa || kind === 0xd) && count === 0xf) {
      const size = 1 << (buf[at]! & 0xf);
      count = uint(at + 1, size);
      at += 1 + size;
    }
    switch (kind) {
      case 0x0:
        return marker === 0x09 ? true : marker === 0x08 ? false : null;
      case 0x1: {
        const size = 1 << count;
        return size === 8 ? Number(buf.readBigInt64BE(at)) : uint(at, size);
      }
      case 0x2:
        return count === 2 ? buf.readFloatBE(at) : buf.readDoubleBE(at);
      case 0x5:
        return buf.toString("latin1", at, at + count);
      case 0x6:
        return Buffer.from(buf.subarray(at, at + count * 2)).swap16().toString("utf16le");
      case 0xa:
        return Array.from({ length: count }, (_, i) => object(uint(at + i * refSize, refSize)));
      case 0xd: {
        const result: Record<string, unknown> = {};
        for (let i = 0; i < count; i++) {
          result[String(object(uint(at + i * refSize, refSize)))] = object(uint(at + (count + i) * refSize, refSize));
        }
        return result;
      }
      default:
        throw new Error(`Unsupported plist object 0x${marker.toString(16)}`);
    }
  };
  return object(top);
}
