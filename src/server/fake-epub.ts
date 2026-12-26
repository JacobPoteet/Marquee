import { deflateRawSync } from "node:zlib";

// For tests: an EPUB built in memory from `path: content`, so no real book
// sits in the repo. Every other file is stored rather than deflated, since a
// real one mixes the two.
export function zip(files: Record<string, string>): Buffer {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  Object.entries(files).forEach(([path, content], i) => {
    const name = Buffer.from(path);
    const full = Buffer.from(content);
    const method = i % 2 === 0 ? 0 : 8;
    const packed = method === 0 ? full : deflateRawSync(full);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(full.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(full.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    parts.push(local, name, packed);
    directory.push(central, name);
    offset += local.length + name.length + packed.length;
  });
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(directory.length / 2, 8);
  end.writeUInt16LE(directory.length / 2, 10);
  end.writeUInt32LE(Buffer.concat(directory).length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...directory, end]);
}

export function epub(pages: string[], { title = "A Year of Mornings", extra = {} }: { title?: string; extra?: Record<string, string> } = {}): Buffer {
  const items = pages.map((_, i) => `<item id="p${i}" href="text/p%20${i}.xhtml" media-type="application/xhtml+xml"/>`).join("");
  const spine = pages.map((_, i) => `<itemref idref="p${i}"/>`).join("");
  return zip({
    mimetype: "application/epub+zip",
    "META-INF/container.xml": `<?xml version="1.0"?><container><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
    "OEBPS/book.opf": `<package><metadata><dc:title id="t">${title}</dc:title><dc:creator>N. &amp; O. Body</dc:creator></metadata><manifest>${items}</manifest><spine>${spine}</spine></package>`,
    ...Object.fromEntries(pages.map((page, i) => [`OEBPS/text/p ${i}.xhtml`, `<?xml version="1.0"?><!DOCTYPE html><html><head><title>January 1</title></head><body>${page}</body></html>`])),
    ...extra,
  });
}

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// A whole year, one page a day, with no February 29.
export function yearBook(title?: string): Buffer {
  const pages = MONTHS.flatMap((month, m) => Array.from({ length: new Date(2025, m + 1, 0).getDate() }, (_, d) => `<h2>${month} ${d + 1}</h2><h2>Day ${d + 1} of ${month}</h2><p>One plain thought.</p><p>And another.</p>`));
  return epub(pages, { title });
}
