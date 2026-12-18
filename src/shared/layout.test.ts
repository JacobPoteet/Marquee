import { describe, expect, it } from "vitest";
import { span, type TileSize } from "../widgets/placement.ts";
import type { Level } from "../widgets/provider.ts";
import { cellsAsked, COLS, fit, grewIn, homeLayout, pack, ROWS, type Item, type Layout } from "./layout.ts";

const item = (id: string, size: TileSize, busy: TileSize | null = null, level: Level = "quiet", shrink = true): Item => ({ id, size, busy, level, shrink });

// A quiet wall like the canvas's: 22 of 24 cells in use. `pin` keeps the
// three large tiles from shrinking.
const wall = (levels: Record<string, Level> = {}, pin = false): Item[] => [
  item("clock", "large", null, "quiet", !pin),
  item("stocks", "large", null, "quiet", !pin),
  item("weather", "large", null, "quiet", !pin),
  item("homelab", "wide", "large", levels.homelab),
  item("plex", "small", "large", levels.plex),
  item("downloads", "small", "tall", levels.downloads),
  item("pihole", "tall"),
  item("library", "tall", "large", levels.library),
  item("bookmarks", "wide"),
];

// Every tile inside the grid, no two overlapping.
function valid(layout: Layout): boolean {
  const grid = new Set<string>();
  for (const place of Object.values(layout)) {
    const { w, h } = span[place.size];
    if (place.col + w > COLS || place.row + h > ROWS) return false;
    for (let r = place.row; r < place.row + h; r++) {
      for (let c = place.col; c < place.col + w; c++) {
        if (grid.has(`${r},${c}`)) return false;
        grid.add(`${r},${c}`);
      }
    }
  }
  return true;
}


describe("pack", () => {
  it("places tiles in listed order at the first spot that fits, as CSS row dense does", () => {
    const layout = pack(wall())!;
    expect(layout.clock).toEqual({ size: "large", col: 0, row: 0 });
    expect(layout.stocks).toEqual({ size: "large", col: 2, row: 0 });
    expect(layout.weather).toEqual({ size: "large", col: 4, row: 0 });
    expect(layout.homelab).toEqual({ size: "wide", col: 0, row: 2 });
    expect(layout.pihole).toEqual({ size: "tall", col: 4, row: 2 });
    expect(valid(layout)).toBe(true);
  });

  it("gives up on a wall that does not pack in order", () => {
    expect(pack(Array.from({ length: 7 }, (_, i) => item(`t${i}`, "large")))).toBeNull();
  });
});

describe("homeLayout", () => {
  it("shrinks the last listed quiet tiles until an overfull page fits", () => {
    const items = [...wall(), item("paris", "large"), item("tokyo", "large"), item("london", "large")];
    expect(cellsAsked(items)).toBe(34);
    const started = performance.now();
    const layout = homeLayout(items)!;
    expect(performance.now() - started).toBeLessThan(500);
    expect(valid(layout)).toBe(true);
    expect(Object.keys(layout)).toHaveLength(items.length);
    // The first tiles keep their size; the shrinking starts from the end.
    expect(layout.clock!.size).toBe("large");
    expect(layout.london!.size).toBe("small");
  });

  it("arranges tiles that fit but don't pack in listed order", () => {
    // Five smalls then a large: packing leaves the large no 2 by 2 hole.
    const items = [item("a", "wide"), item("b", "wide"), item("c", "wide"), item("d", "small"), item("e", "large"), item("f", "large"), item("g", "large"), item("h", "small")];
    expect(cellsAsked(items)).toBe(20);
    expect(pack(items)).toBeNull();
    const layout = homeLayout(items)!;
    expect(valid(layout)).toBe(true);
    expect(Object.values(layout).map((p) => p.size)).toEqual(items.map((i) => i.size));
  });

  it("gives up when even every tile at its smallest is too many", () => {
    expect(homeLayout(Array.from({ length: 25 }, (_, i) => item(`t${i}`, "small")))).toBeNull();
  });

  it("shrinks a square tile, such as the cameras, from large straight to small", () => {
    const items = [
      ...Array.from({ length: 4 }, (_, i) => item(`l${i}`, "large", null, "quiet", false)),
      { ...item("cameras", "large"), shapes: ["small", "large"] as const },
      item("plex", "small", "large", "active"),
      item("pihole", "small", null, "quiet", false),
    ];
    const layout = fit(items)!;
    expect(valid(layout)).toBe(true);
    expect(layout.plex!.size).toBe("large");
    expect(layout.cameras!.size).toBe("small");
  });

  it("shrinks the cameras last, after every other tile that may shrink", () => {
    // The wall as it is built: 26 cells asked, 24 in the grid. The cameras and
    // downloads are listed late, so they used to give way before the rest.
    const items: Item[] = [
      item("clock", "large"),
      item("markets", "large"),
      item("bookmarks", "wide"),
      item("homelab", "wide"),
      item("plex", "large"),
      item("library", "tall"),
      item("pihole", "tall"),
      { ...item("cameras", "large"), shapes: ["small", "large"], shrinkLast: true },
      { ...item("downloads", "wide"), shapes: ["small", "wide", "large"] },
    ];
    expect(cellsAsked(items)).toBe(26);
    const layout = homeLayout(items)!;
    expect(valid(layout)).toBe(true);
    expect(layout.cameras!.size).toBe("large");
    // Something else gave up the room instead.
    expect(["library", "pihole", "downloads"].some((id) => layout[id]!.size === "small")).toBe(true);
  });

  it("still shrinks the cameras when nothing else can give more", () => {
    const items: Item[] = [
      ...Array.from({ length: 5 }, (_, i) => item(`l${i}`, "large", null, "quiet", false)),
      { ...item("cameras", "large"), shapes: ["small", "large"], shrinkLast: true },
      item("pihole", "small", null, "quiet", false),
    ];
    expect(cellsAsked(items)).toBe(25);
    expect(homeLayout(items)!.cameras!.size).toBe("small");
  });

  it("never shrinks a tile marked shrink: false to make a page fit", () => {
    const items = [...Array.from({ length: 6 }, (_, i) => item(`l${i}`, "large", null, "quiet", false)), item("x", "small")];
    expect(homeLayout(items)).toBeNull();
  });
});

describe("fit", () => {
  it("makes a busy tile's room from the other tiles before the cameras", () => {
    // Plex grows while it streams. The cameras are listed after Pi-hole, so
    // they used to be the first to give way.
    const items: Item[] = [
      item("clock", "large"),
      item("markets", "large"),
      item("bookmarks", "wide"),
      item("homelab", "wide"),
      item("plex", "small", "large", "active"),
      { ...item("downloads", "small"), shapes: ["small", "wide", "large"] },
      item("library", "tall"),
      item("pihole", "tall"),
      { ...item("cameras", "large"), shapes: ["small", "large"], shrinkLast: true },
    ];
    const layout = fit(items)!;
    expect(valid(layout)).toBe(true);
    expect(layout.plex!.size).toBe("large");
    expect(layout.cameras!.size).toBe("large");
    expect(layout.pihole!.size).toBe("small");
  });

  it("grows a busy tile on an overfull page too", () => {
    const items = [...wall({ plex: "active" }), item("paris", "large")];
    const layout = fit(items)!;
    expect(valid(layout)).toBe(true);
    expect(layout.plex!.size).toBe("large");
  });

  it("keeps the home layout while everything is quiet", () => {
    expect(fit(wall())).toEqual(pack(wall()));
  });

  it("grows a busy tile and shrinks neighbours, the last listed first, without moving the top row", () => {
    const home = pack(wall())!;
    const layout = fit(wall({ plex: "active" }))!;
    expect(valid(layout)).toBe(true);
    expect(layout.plex!.size).toBe("large");
    // Bookmarks are listed last, so they give up room and Pi-hole keeps its size.
    expect(layout.bookmarks!.size).toBe("small");
    expect(layout.pihole!.size).toBe("tall");
    expect(layout.library!.size).toBe("tall");
    for (const id of ["clock", "stocks", "weather"]) expect(layout[id]).toEqual(home[id]);
  });

  it("returns to home once the wall is quiet again", () => {
    const busy = fit(wall({ plex: "active" }))!;
    expect(fit(wall(), busy)).toEqual(pack(wall()));
  });

  it("lets an alert keep its room when there is not space for every busy tile", () => {
    // With the large tiles pinned, the alert takes the last two free cells.
    // Busy tiles never shrink to make room, so the stream and imports wait.
    const layout = fit(wall({ plex: "active", homelab: "alert", library: "active" }, true))!;
    expect(valid(layout)).toBe(true);
    expect(layout.homelab!.size).toBe("large");
    expect(layout.plex!.size).toBe("small");
    expect(layout.library!.size).toBe("tall");

    // Once the homelab is quiet it gives up room too, and both busy tiles grow.
    const calmer = fit(wall({ plex: "active", library: "active" }, true))!;
    expect(valid(calmer)).toBe(true);
    expect([calmer.plex!.size, calmer.library!.size]).toEqual(["large", "large"]);
    expect([calmer.homelab!.size, calmer.pihole!.size, calmer.bookmarks!.size]).toEqual(["small", "small", "small"]);
  });

  it("never shrinks a tile marked shrink: false", () => {
    const items = wall({ plex: "active" }).map((i) => (i.id === "bookmarks" ? { ...i, shrink: false } : i));
    const layout = fit(items)!;
    expect(layout.bookmarks!.size).toBe("wide");
    expect(layout.plex!.size).toBe("large");
    expect(valid(layout)).toBe(true);
  });

  it("keeps a growing tile anchored and moves its neighbours as little as it can", () => {
    const items = [item("a", "small", "large", "active"), item("b", "small"), item("c", "small")];
    const layout = fit(items)!;
    expect(layout.a).toEqual({ size: "large", col: 0, row: 0 });
    // b and c sat at columns 1 and 2 of the top row; one step right each clears it.
    expect(layout.b).toEqual({ size: "small", col: 2, row: 0 });
    expect(layout.c).toEqual({ size: "small", col: 3, row: 0 });
  });

  it("keeps the layout it shows when the levels have not changed", () => {
    const layout = fit(wall({ plex: "active", homelab: "alert" }))!;
    expect(fit(wall({ plex: "active", homelab: "alert" }), layout)).toEqual(layout);
  });

  it("names the tiles that grew", () => {
    const before = pack(wall())!;
    const after = fit(wall({ plex: "active" }))!;
    expect(grewIn(before, after)).toEqual(["plex"]);
  });

  it("finds a layout fast on a full wall with several busy tiles", () => {
    const items: Item[] = [
      ...wall({ plex: "active", homelab: "alert", downloads: "active", library: "active" }),
      item("bookmarks", "small"),
      item("search", "small"),
    ];
    const started = performance.now();
    const layout = fit(items)!;
    expect(performance.now() - started).toBeLessThan(500);
    expect(valid(layout)).toBe(true);
    expect(layout.homelab!.size).toBe("large");
  });

describe("standby tiles", () => {
  const standby = (id: string, size: TileSize, level: Level = "quiet", takes?: string): Item => ({ ...item(id, size, null, level), standby: true, ...(takes && { takes }) });

  it("leaves a quiet standby tile out of the home layout", () => {
    expect(fit([...wall(), standby("sports", "wide")])).toEqual(pack(wall()));
    expect(homeLayout([...wall(), standby("sports", "large")])).toEqual(pack(wall()));
    expect(cellsAsked([...wall(), standby("sports", "large")])).toBe(cellsAsked(wall()));
  });

  it("swaps a busy standby tile into the place of the tile it takes, at that size, and moves nothing else", () => {
    const home = pack(wall())!;
    const layout = fit([...wall(), standby("sports", "wide", "active", "plex")])!;
    expect(layout.plex).toBeUndefined();
    expect(layout.sports).toEqual(home.plex);
    for (const id of Object.keys(home)) if (id !== "plex") expect(layout[id]).toEqual(home[id]);
  });

  it("makes room for a busy standby tile with nothing to take by shrinking quiet tiles, the last listed first", () => {
    // The wall has two cells free; a large tile needs two more.
    const wide = fit([...wall(), standby("sports", "wide", "active")])!;
    expect(wide.sports!.size).toBe("wide");
    expect(wide.bookmarks!.size).toBe("wide");
    const layout = fit([...wall(), standby("sports", "large", "active")])!;
    expect(valid(layout)).toBe(true);
    expect(layout.sports!.size).toBe("large");
    expect(layout.bookmarks!.size).toBe("small");
    for (const id of Object.keys(pack(wall())!)) expect(layout[id]).toBeDefined();
  });

  it("brings a standby tile with nothing to take in at its busy size", () => {
    const layout = fit([...wall(), { ...standby("plex2", "small", "active"), busy: "wide" }])!;
    expect(layout.plex2!.size).toBe("wide");
  });

  it("keeps a busy standby tile off the wall when even shrinking finds no room", () => {
    const pinned = wall({}, true).map((it) => ({ ...it, shrink: false }));
    const layout = fit([...pinned, standby("sports", "large", "active")])!;
    expect(layout.sports).toBeUndefined();
    expect(layout).toEqual(pack(pinned));
  });

  it("still lets other tiles grow beside a standby tile in a taken place", () => {
    const layout = fit([...wall({ homelab: "active" }), standby("sports", "small", "active", "plex")])!;
    expect(valid(layout)).toBe(true);
    expect(layout.homelab!.size).toBe("large");
    expect(layout.sports!.size).toBe("small");
  });
});
});

describe("guests", () => {
  const item = (id: string, size: Item["size"], more: Partial<Item> = {}): Item => ({ id, size, busy: null, level: "quiet", shrink: true, ...more });
  const guest = (id: string, size: Item["size"], more: Partial<Item> = {}) => item(id, size, { standby: true, turn: true, ...more });
  // Four large tiles leave a 2 by 4 strip on the right.
  const home = ["a", "b", "c", "d"].map((id, i) => item(id, "large", i === 1 ? { busy: "large" } : {}));

  it("sit in free cells and move nothing", () => {
    const base = fit(home)!;
    const seated = fit([...home, guest("g", "tall"), guest("h", "large")])!;
    for (const id of ["a", "b", "c", "d"]) expect(seated[id]).toEqual(base[id]);
    expect(seated.g!.size).toBe("tall");
    expect(Object.keys(seated)).toContain("h");
  });

  it("keep the seat the server gave, take a smaller one when theirs is gone, and stay off a full wall", () => {
    const free = fit([...home, guest("g", "tall")])!.g!;
    const seat = { ...free, col: free.col + 1 };
    expect(fit([...home, guest("g", "tall", { seat })])!.g).toEqual(seat);
    const full = [...home, item("e", "large"), item("f", "wide"), item("i", "small")];
    expect(fit([...full, guest("g", "tall", { seat })])!.g!.size).toBe("small");
    expect(fit([...full, item("j", "small"), guest("g", "tall")])!.g).toBeUndefined();
  });

  it("take an idle tile's place at its size, and make way for a busy tile", () => {
    const borrowed = fit([...home, guest("g", "small", { takes: "d" })])!;
    expect(borrowed.d).toBeUndefined();
    expect(borrowed.g!.size).toBe("large");
    const busy = fit([...home, item("p", "large", { standby: true, level: "active", busy: "large" }), guest("g", "large", { seat: { size: "large", col: 2, row: 2 } })])!;
    expect(busy.p!.size).toBe("large");
    expect(busy.g).toEqual({ size: "large", col: 2, row: 2 });
  });
});
