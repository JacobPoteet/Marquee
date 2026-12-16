// `npm run icon`: Marquee's mark, from one set of shapes. It writes the
// desktop app's icons into desktop/ and the wall's favicon into
// src/client/public/, so the tray, the taskbar, the installer and the browser
// tab match. The project page (site/index.html) inlines the same SVG. The
// files are committed; run this again only to change the shapes.

import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

type Rect = { x: number; y: number; w: number; h: number; r: number; color: string };

// The favicon, on its 32-unit grid.
const shapes: Rect[] = [
  { x: 0, y: 0, w: 32, h: 32, r: 6, color: "#141413" },
  { x: 5, y: 7, w: 12, h: 12, r: 2, color: "#faf9f5" },
  { x: 19, y: 7, w: 8, h: 5, r: 1.5, color: "#b0aea5" },
  { x: 19, y: 14, w: 8, h: 5, r: 1.5, color: "#d97757" },
  { x: 5, y: 21, w: 22, h: 4, r: 1.5, color: "#b0aea5" },
];

writeFileSync("src/client/public/favicon.svg", svg());
console.log("src/client/public/favicon.svg");

for (const [file, size] of [
  ["desktop/icon.png", 512],
  ["desktop/tray.png", 16],
  ["desktop/tray@2x.png", 32],
] as const) {
  writeFileSync(file, png(size, draw(size)));
  console.log(`${file} ${size}px`);
}

function svg(): string {
  const rects = shapes.map(({ x, y, w, h, r, color }) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${color}"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${rects.join("")}</svg>\n`;
}

// RGBA pixels, 4x4 samples a pixel so the corners are smooth.
function draw(size: number): Uint8Array {
  const pixels = new Uint8Array(size * size * 4);
  const scale = size / 32;
  const steps = 4;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < steps; sy++) {
        for (let sx = 0; sx < steps; sx++) {
          const x = (px + (sx + 0.5) / steps) / scale;
          const y = (py + (sy + 0.5) / steps) / scale;
          // The topmost shape under the sample wins.
          const hit = shapes.findLast((shape) => inside(shape, x, y));
          if (!hit) continue;
          const [hr, hg, hb] = rgb(hit.color);
          r += hr; g += hg; b += hb; a += 255;
        }
      }
      const n = steps * steps;
      const covered = a / 255;
      const at = (py * size + px) * 4;
      pixels[at] = covered ? Math.round(r / covered) : 0;
      pixels[at + 1] = covered ? Math.round(g / covered) : 0;
      pixels[at + 2] = covered ? Math.round(b / covered) : 0;
      pixels[at + 3] = Math.round(a / n);
    }
  }
  return pixels;
}

function inside({ x, y, w, h, r }: Rect, px: number, py: number): boolean {
  if (px < x || py < y || px > x + w || py > y + h) return false;
  const cx = Math.min(Math.max(px, x + r), x + w - r);
  const cy = Math.min(Math.max(py, y + r), y + h - r);
  return (px - cx) ** 2 + (py - cy) ** 2 <= r * r;
}

function rgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function png(size: number, pixels: Uint8Array): Buffer {
  const rows = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    rows[y * (size * 4 + 1)] = 0;
    Buffer.from(pixels.buffer, y * size * 4, size * 4).copy(rows, y * (size * 4 + 1) + 1);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function crc32(data: Buffer): number {
  let crc = ~0;
  for (const byte of data) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}
