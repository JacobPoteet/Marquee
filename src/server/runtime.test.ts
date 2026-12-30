import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DashboardConfig } from "../shared/schema.ts";
import type { Provider, Providers, WidgetState } from "../widgets/provider.ts";
import { parseConfig } from "./config.ts";
import { candidates, WidgetRuntime } from "./runtime.ts";

// The runtime runs whatever providers it is given, so these tests hand the
// clock widget a fake one.

function config(text: string, providers: Providers = {}): DashboardConfig {
  const result = parseConfig(text, { CLOCK_KEY: "hunter2" }, providers);
  if (!result.ok) throw new Error(result.errors.join("; "));
  return result.config;
}

const twoClocks = `
pages:
  - name: Home
    widgets:
      - type: clock
      - type: bookmarks
        groups: []
      - type: clock
        timezone: Europe/Paris
`;

let runtime: WidgetRuntime;
let events: Array<[string, WidgetState]>;
// Each widget's id, in the order `start` was given them.
let ids: string[];
const at = (index: number): WidgetState | undefined => runtime.states[ids[index]!];

beforeEach(() => {
  vi.useFakeTimers();
  events = [];
});

afterEach(() => {
  runtime?.close();
  vi.useRealTimers();
});

function start(providers: Providers, text = twoClocks): WidgetRuntime {
  runtime = new WidgetRuntime(providers, () => Date.now());
  runtime.subscribe((id, state) => events.push([id, state]));
  const first = config(text, providers);
  ids = first.pages.flatMap((page) => page.widgets.map((widget) => widget.id));
  runtime.apply(first);
  return runtime;
}

describe("WidgetRuntime", () => {
  it("carries out a press with the last good data, says why one failed, and checks again after both", async () => {
    const fetch = vi.fn(async () => ({ n: 1 }));
    const act = vi.fn(async (_widget: unknown, name: string) => {
      if (name === "bad") throw new Error("Refused");
    });
    start({ clock: { every: () => 60_000, fetch, act } as Provider }, "pages: [{ name: Home, widgets: [{ type: clock }] }]");
    expect(await runtime.act(ids[0]!, "good")).toEqual({ ok: false, error: "That is no longer on the wall" });
    await vi.advanceTimersByTimeAsync(0);
    expect(await runtime.act(ids[0]!, "good")).toEqual({ ok: true });
    expect(act.mock.calls[0]!.slice(1, 3)).toEqual(["good", { n: 1 }]);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(await runtime.act(ids[0]!, "bad")).toEqual({ ok: false, error: "Refused" });
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect((await runtime.act("0.nothing", "good")).ok).toBe(false);
  });

  it("checks at once when a provider's open connection wakes it, and stops the connection with the widget", async () => {
    let wake = () => {};
    let signal: AbortSignal | undefined;
    const fetch = vi.fn(async () => ({ n: fetch.mock.calls.length }));
    const listen = vi.fn((_widget: unknown, context: { signal: AbortSignal; wake: () => void }) => {
      wake = context.wake;
      signal = context.signal;
    });
    start({ clock: { every: () => 60_000, fetch, listen } }, "pages: [{ name: Home, widgets: [{ type: clock }] }]");
    await vi.advanceTimersByTimeAsync(0);
    expect(listen).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(1);

    wake();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(2);
    // The next check still waits a full interval from the woken one.
    await vi.advanceTimersByTimeAsync(59_000);
    expect(fetch).toHaveBeenCalledTimes(2);

    runtime.apply(config("pages: [{ name: Home, widgets: [] }]"));
    expect(signal?.aborted).toBe(true);
    wake();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("runs one instance per widget with a provider and caches the result", async () => {
    const fetch = vi.fn(async (widget: { timezone?: string }) => ({ zone: widget.timezone ?? "local" }));
    start({ clock: { every: () => 5000, fetch } });
    await vi.advanceTimersByTimeAsync(0);

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(runtime.states).toMatchObject({
      "0.clock": { status: "ok", data: { zone: "local" }, every: 5000 },
      "0.clock-2": { status: "ok", data: { zone: "Europe/Paris" } },
    });
    expect(Object.keys(runtime.states)).not.toContain("0.bookmarks");
  });

  it("waits as long as next says after a fetch that worked, and every after one that failed", async () => {
    let fail = false;
    const fetch = vi.fn(async () => {
      if (fail) throw new Error("down");
      return { slow: true };
    });
    start({ clock: { every: () => 5000, next: () => 60_000, fetch } }, "pages: [{ name: Home, widgets: [{ type: clock }] }]");
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(59_000);
    expect(fetch).toHaveBeenCalledTimes(1);
    fail = true;
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("gives no timer or state to a widget its provider has switched off", async () => {
    const fetch = vi.fn(async () => ({}));
    start({ clock: { enabled: (widget: { timezone?: string }) => widget.timezone !== undefined, every: () => 5000, fetch } });
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(Object.keys(runtime.states)).toEqual(["0.clock-2"]);
  });

  it("gives no timer or state to a widget switched off with show: off", async () => {
    const fetch = vi.fn(async () => ({}));
    start({ clock: { every: () => 5000, fetch } }, "pages: [{ name: Home, widgets: [{ type: clock, show: off }, { type: clock }] }]");
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(Object.keys(runtime.states)).toEqual(["0.clock-2"]);
  });

  it("fetches again each interval but pushes only real changes", async () => {
    let value = 1;
    start({ clock: { every: () => 1000, fetch: async () => ({ value }) } }, "pages: [{ name: Home, widgets: [{ type: clock }] }]");
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(3000);
    expect(events.map(([, state]) => state.status)).toEqual(["loading", "ok"]);

    value = 2;
    await vi.advanceTimersByTimeAsync(1000);
    expect(events.at(-1)?.[1]).toMatchObject({ status: "ok", data: { value: 2 } });
  });

  it("keeps the last data as stale when a fetch fails, and reports an error with none", async () => {
    let fail = false;
    start(
      { clock: { every: () => 1000, fetch: async () => { if (fail) throw new Error("Connection refused"); return { up: true }; } } },
      "pages: [{ name: Home, widgets: [{ type: clock }] }]",
    );
    await vi.advanceTimersByTimeAsync(0);
    fail = true;
    await vi.advanceTimersByTimeAsync(1000);
    expect(at(0)).toMatchObject({ status: "stale", data: { up: true }, error: "Connection refused" });

    runtime.close();
    events = [];
    start({ clock: { every: () => 1000, fetch: async () => { throw new Error("Unauthorized"); } } }, "pages: [{ name: Home, widgets: [{ type: clock }] }]");
    await vi.advanceTimersByTimeAsync(0);
    expect(at(0)).toEqual({ status: "error", error: "Unauthorized", every: 1000 });
  });

  it("gives up on a fetch that ignores its signal, and checks again", async () => {
    let calls = 0;
    start({ clock: { every: () => 10_000, fetch: () => (++calls === 1 ? new Promise(() => {}) : Promise.resolve({ n: calls })) } }, "pages: [{ name: Home, widgets: [{ type: clock }] }]");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(at(0)).toMatchObject({ status: "error", error: "No answer in time" });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(at(0)).toMatchObject({ status: "ok", data: { n: 2 } });
  });

  it("carries on when a provider's rule throws, and says so once", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const boom = () => {
      throw new Error("bad data");
    };
    let n = 0;
    start({ clock: { every: () => 10_000, fetch: async () => ({ n: ++n }), next: boom, listen: boom, idle: boom, turn: boom, news: boom, activity: { level: boom, grow: boom }, spotlight: { has: boom, start: boom } } }, "pages: [{ name: Home, widgets: [{ type: clock }, { type: clock, show: standby }] }]");
    await vi.advanceTimersByTimeAsync(25_000);
    expect(at(0)).toMatchObject({ status: "ok", data: { n: 5 } });
    const told = warn.mock.calls.map(([message]) => String(message));
    expect(told).toContain("clock: activity failed: bad data");
    expect(new Set(told).size).toBe(told.length);
    warn.mockRestore();
  });

  it("times out a fetch that never answers", async () => {
    const fetch = (_: unknown, signal: AbortSignal) =>
      new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
    start({ clock: { every: () => 2000, fetch } }, "pages: [{ name: Home, widgets: [{ type: clock }] }]");
    await vi.advanceTimersByTimeAsync(2000);
    expect(at(0)).toMatchObject({ status: "error", error: "No answer in time" });
  });

  it("keeps an unchanged widget running across a reload and restarts a changed one", async () => {
    const fetch = vi.fn(async () => ({}));
    const providers: Providers = { clock: { every: () => 60_000, fetch } };
    start(providers);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(2);

    runtime.apply(config(twoClocks.replace("Europe/Paris", "Asia/Tokyo"), providers));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(3);

    runtime.apply(config("pages: [{ name: Home, widgets: [] }]", providers));
    expect(runtime.states).toEqual({});
  });
});

describe("a widget that moves", () => {
  const wall = (...widgets: string[]) => `pages: [{ name: Home, widgets: [${widgets.join(", ")}] }]`;
  const lab = '{ type: homelab, services: [{ name: NAS, url: "http://nas.lan" }] }';
  const tokyo = "{ type: clock, timezone: Asia/Tokyo }";

  function watched() {
    const checks: string[] = [];
    const listens: string[] = [];
    const provider = (name: string): Provider => ({
      every: () => 60_000,
      listen: () => void listens.push(name),
      fetch: async (widget, _signal, memory) => {
        checks.push(name);
        memory.set("checks", ((memory.get("checks") as number | undefined) ?? 0) + 1);
        return { checks: memory.get("checks"), size: widget.size };
      },
    });
    return { checks, listens, providers: { clock: provider("clock"), homelab: provider("homelab") } as Providers };
  }

  it("keeps its data and its memory, and is not asked again", async () => {
    const { checks, providers } = watched();
    start(providers, wall("{ type: search }", tokyo, lab));
    await vi.advanceTimersByTimeAsync(0);
    events = [];
    runtime.apply(config(wall(lab, "{ type: search }", tokyo), providers));
    await vi.advanceTimersByTimeAsync(0);
    expect(checks).toEqual(["clock", "homelab"]);
    expect(events).toEqual([]);
    expect(at(2)).toMatchObject({ status: "ok", data: { checks: 1 } });
  });

  it("looks again at a new size, with its data still up and its connection open", async () => {
    const { checks, listens, providers } = watched();
    start(providers, wall(lab));
    await vi.advanceTimersByTimeAsync(0);
    events = [];
    runtime.apply(config(wall(lab.replace("}] }", "}], size: large }")), providers));
    expect(at(0)).toMatchObject({ status: "ok", data: { checks: 1 } });
    await vi.advanceTimersByTimeAsync(0);
    expect(at(0)).toMatchObject({ status: "ok", data: { checks: 2, size: "large" } });
    expect(events.map(([, state]) => state.status)).toEqual(["ok"]);
    expect([checks, listens]).toEqual([["homelab", "homelab"], ["homelab"]]);
  });

  it("starts afresh when what it fetches changes", async () => {
    const { providers } = watched();
    start(providers, wall(lab));
    await vi.advanceTimersByTimeAsync(0);
    runtime.apply(config(wall(lab.replace("nas.lan", "nas2.lan")), providers));
    expect(at(0)).toMatchObject({ status: "loading" });
    await vi.advanceTimersByTimeAsync(0);
    expect(at(0)).toMatchObject({ status: "ok", data: { checks: 1 } });
  });
});

describe("levels", () => {
  // Pacing has its own tests (director.test.ts); here every change shows at once.
  const one = "{ director: { gap: 0 }, pages: [{ name: Home, widgets: [{ type: clock }] }] }";
  const level = () => at(0)?.level ?? "quiet";

  it("grows once a level has held for rise, and shrinks once quiet has held for settle", async () => {
    let busy = false;
    start(
      { clock: { every: () => 10_000, fetch: async () => ({ busy }), activity: { level: (_w, d) => ((d as { busy: boolean }).busy ? "alert" : "quiet"), rise: 20_000, settle: 60_000 } } },
      one,
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(level()).toBe("quiet");

    busy = true;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(level()).toBe("quiet");
    await vi.advanceTimersByTimeAsync(20_000);
    expect(level()).toBe("alert");

    // A flap shorter than settle never shrinks the tile.
    busy = false;
    await vi.advanceTimersByTimeAsync(10_000);
    busy = true;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(level()).toBe("alert");

    busy = false;
    await vi.advanceTimersByTimeAsync(50_000);
    expect(level()).toBe("alert");
    await vi.advanceTimersByTimeAsync(20_000);
    expect(level()).toBe("quiet");
  });

  it("sends the size a busy tile asks for, and drops it once quiet", async () => {
    let streams = 1;
    start(
      { clock: { every: () => 10_000, fetch: async () => ({ streams }), activity: { level: (_w, d) => ((d as { streams: number }).streams > 0 ? "active" : "quiet"), grow: (_w, d) => ((d as { streams: number }).streams === 1 ? "wide" : undefined) } } },
      one,
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(at(0)?.grow).toBe("wide");
    streams = 2;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(at(0)?.level).toBe("active");
    expect(at(0)?.grow).toBeUndefined();
    streams = 0;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(at(0)?.grow).toBeUndefined();
  });

  it("lets a level age out between fetches, and pushes the change", async () => {
    const until = Date.now() + 12_000;
    start({ clock: { every: () => 600_000, fetch: async () => ({}), activity: { level: (_w, _d, now) => (now < until ? "active" : "quiet") } } }, one);
    await vi.advanceTimersByTimeAsync(0);
    expect(level()).toBe("active");
    await vi.advanceTimersByTimeAsync(15_000);
    expect(level()).toBe("quiet");
    expect(events.at(-1)?.[1].level).toBeUndefined();
  });

  it("grows one tile at a time, a gap apart, through the director", async () => {
    start(
      { clock: { every: () => 600_000, fetch: async () => ({}), activity: { level: () => "active" } } },
      "pages: [{ name: Home, widgets: [{ type: clock }, { type: clock, timezone: UTC }] }]",
    );
    await vi.advanceTimersByTimeAsync(0);
    expect([at(0)?.level, at(1)?.level]).toEqual(["active", undefined]);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(at(1)?.level).toBe("active");
  });

  it("shows off a widget once the wall has been still, with fresh data for it", async () => {
    start(
      {
        clock: {
          every: () => 600_000,
          fetch: async (_w, _s, memory) => ({ lit: memory.get("lit") === true }),
          spotlight: { has: () => true, start: (_w, memory) => memory.set("lit", true) },
        },
      },
      "{ director: { idle: 1, hold: 1 }, pages: [{ name: Home, widgets: [{ type: clock, size: wide, busy: large }] }] }",
    );
    await vi.advanceTimersByTimeAsync(55_000);
    expect(at(0)?.spotlight).toBeUndefined();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(at(0)).toMatchObject({ level: "active", spotlight: true, data: { lit: true } });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(at(0)?.spotlight).toBeUndefined();
    expect(at(0)?.level).toBeUndefined();
  });

  it("gives an in-place view its turn every `turns` minutes, with fresh data and no growth", async () => {
    start(
      {
        clock: {
          every: () => 600_000,
          fetch: async (_w, _s, memory) => ({ turns: (memory.get("turns") as number | undefined) ?? 0 }),
          spotlight: { has: () => true, start: (_w, memory) => memory.set("turns", ((memory.get("turns") as number | undefined) ?? 0) + 1), inPlace: true },
        },
      },
      "{ director: { idle: 30, hold: 1, turns: 2 }, pages: [{ name: Home, widgets: [{ type: clock }] }] }",
    );
    await vi.advanceTimersByTimeAsync(115_000);
    expect(at(0)?.spotlight).toBeUndefined();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(at(0)).toMatchObject({ spotlight: true, data: { turns: 1 } });
    expect(at(0)?.level).toBeUndefined();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(at(0)?.spotlight).toBeUndefined();
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    expect(at(0)).toMatchObject({ spotlight: true, data: { turns: 2 } });
  });

  it("never keeps a tile busy on stale data", async () => {
    let fail = false;
    start(
      {
        clock: {
          every: () => 5000,
          fetch: async () => {
            if (fail) throw new Error("down");
            return {};
          },
          activity: { level: () => "active" },
        },
      },
      one,
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(level()).toBe("active");
    fail = true;
    await vi.advanceTimersByTimeAsync(5000);
    expect(at(0)?.status).toBe("stale");
    expect(level()).toBe("quiet");
  });
});

describe("secrets", () => {
  it("strips ${NAME} values and provider secret keys from the client config", () => {
    const text = `
title: \${CLOCK_KEY}
pages:
  - name: Home
    widgets:
      - type: clock
        timezone: \${CLOCK_KEY}
`;
    const providers = { clock: { every: () => 1000, fetch: async () => ({}), secret: ["format"] } } as Providers;
    const result = parseConfig(text, { CLOCK_KEY: "hunter2" }, providers);
    if (!result.ok) throw new Error(result.errors.join("; "));

    expect(result.config.pages[0]!.widgets[0]).toMatchObject({ timezone: "hunter2", format: "12h" });
    expect(JSON.stringify(result.clientConfig)).not.toContain("hunter2");
    expect(result.clientConfig.pages[0]!.widgets[0]).not.toHaveProperty("format");
    expect(result.clientConfig.pages[0]!.widgets[0]).toHaveProperty("size", "large");
  });
});

describe("standby", () => {
  it("sends a busy standby widget the idle tile it takes, and drops it once the tile is busy", async () => {
    let plex = 0;
    let game = false;
    start(
      {
        tautulli: { every: () => 10_000, fetch: async () => ({ plex }), idle: (_w, d) => (d as { plex: number }).plex === 0 },
        clock: { every: () => 10_000, fetch: async () => ({ game }), activity: { level: (_w, d) => ((d as { game: boolean }).game ? "active" : "quiet") } },
      },
      `{ director: { gap: 0 }, pages: [{ name: Home, widgets: [
        { type: tautulli, url: "http://t", key: k },
        { type: clock, show: standby, replaces: [tautulli] },
      ] }] }`,
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(at(1)?.takes).toBeUndefined();
    game = true;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(at(1)).toMatchObject({ level: "active", takes: ids[0] });
    plex = 1;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(at(1)?.level).toBe("active");
    expect(at(1)?.takes).toBeUndefined();
  });

  it("never offers a standby widget for the spotlight", async () => {
    start(
      { clock: { every: () => 10_000, fetch: async () => ({}), spotlight: { has: () => true, inPlace: true } } },
      "{ director: { gap: 0, idle: 1, hold: 1 }, pages: [{ name: Home, widgets: [{ type: clock, show: standby }] }] }",
    );
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    expect(at(0)?.spotlight).toBeUndefined();
  });
});

describe("standby turns", () => {
  const MIN = 60_000;
  const items = (data: unknown) => (data as { items: string[] }).items;
  // Four large tiles and a wide one leave two cells free, side by side.
  const wall = (standby: string, director = "gap: 0") => `{ director: { ${director} }, pages: [{ name: Home, widgets: [
    { type: bookmarks, size: large, groups: [] }, { type: bookmarks, size: large, groups: [] }, { type: bookmarks, size: large, groups: [] },
    { type: bookmarks, size: large, groups: [] }, { type: bookmarks, size: large, groups: [] }, { type: bookmarks, size: wide, groups: [] },
    ${standby}
  ] }] }`;

  it("seats widgets in free cells, waits with the rest, and brings the next up a while after one leaves", async () => {
    start({ clock: { every: () => 10_000, fetch: async () => ({}) } }, wall("{ type: clock, size: wide, show: standby }, { type: clock, size: small, show: standby }"));
    await vi.advanceTimersByTimeAsync(MIN);
    expect(at(6)).toMatchObject({ turn: "turn", seat: { size: "wide", col: 4, row: 3 } });
    expect(at(6)?.level).toBeUndefined();
    expect(at(7)).toMatchObject({ next: 1 });
    await vi.advanceTimersByTimeAsync(23 * MIN);
    expect(at(7)).toMatchObject({ turn: "turn", seat: { size: "small" } });
    expect(at(6)?.turn).toBeUndefined();
  });

  it("gives widgets with nothing to fetch a turn, and skips idle ones and rotate: false", async () => {
    start(
      { tautulli: { every: () => 10_000, fetch: async () => ({}), idle: () => true } },
      wall('{ type: tautulli, size: small, show: standby, url: "http://t", key: k }, { type: search, size: small, show: standby, rotate: false }, { type: bookmarks, size: small, show: standby, groups: [] }'),
    );
    await vi.advanceTimersByTimeAsync(5 * MIN);
    expect([6, 7, 8].map((i) => at(i)?.turn)).toEqual([undefined, undefined, "turn"]);
  });

  it("learns what is there on the first check, and treats only what comes later as news", async () => {
    let list = ["old"];
    start(
      { clock: { every: () => 10_000, fetch: async () => ({ items: list }), news: (_w, d) => items(d).map((key) => ({ key, quiet: key.startsWith("later") })) } },
      wall("{ type: clock, size: wide, show: standby, rotate: false }"),
    );
    await vi.advanceTimersByTimeAsync(MIN);
    expect(at(6)?.turn).toBeUndefined();
    list = ["old", "later"];
    await vi.advanceTimersByTimeAsync(MIN);
    expect(at(6)?.turn).toBeUndefined();
    list = ["old", "later", "fresh"];
    await vi.advanceTimersByTimeAsync(10_000);
    expect(at(6)?.turn).toBe("new");
    await vi.advanceTimersByTimeAsync(16 * MIN);
    expect(at(6)?.turn).toBeUndefined();
    // Gone for a check and back again is not news.
    list = ["old"];
    await vi.advanceTimersByTimeAsync(10_000);
    list = ["old", "fresh"];
    await vi.advanceTimersByTimeAsync(MIN);
    expect(at(6)?.turn).toBeUndefined();
  });

  it("learns nothing from a check that saw only part of the picture", async () => {
    let part = true;
    start(
      { clock: { every: () => 10_000, fetch: async () => ({ items: part ? null : ["a"] }), news: (_w, d) => items(d)?.map((key) => ({ key })) ?? null } },
      wall("{ type: clock, size: wide, show: standby, rotate: false }"),
    );
    await vi.advanceTimersByTimeAsync(MIN);
    part = false;
    await vi.advanceTimersByTimeAsync(MIN);
    expect(at(6)?.turn).toBeUndefined();
  });

  it("keeps a still wall still with spotlight off, and a tile up through a failed check", async () => {
    const still = { clock: { every: () => 10_000, fetch: async () => ({}) } };
    start(still, wall("{ type: clock, size: wide, show: standby }", "gap: 0, spotlight: false"));
    await vi.advanceTimersByTimeAsync(MIN);
    expect(at(6)?.turn).toBeUndefined();
    runtime.close();
    let fails = false;
    start({ clock: { every: () => 10_000, fetch: async () => { if (fails) throw new Error("down"); return {}; } } }, wall("{ type: clock, size: wide, show: standby }"));
    await vi.advanceTimersByTimeAsync(MIN);
    fails = true;
    await vi.advanceTimersByTimeAsync(MIN);
    expect(at(6)).toMatchObject({ status: "stale", turn: "turn" });
  });
});

describe("candidates", () => {
  const widgets = (text: string) => config(`pages: [{ name: Home, widgets: [${text}] }]`).pages[0]!.widgets;

  it("takes the tiles replaces names, by type or title, in that order", () => {
    const page = widgets(`{ type: stocks, symbols: [AAPL] }, { type: clock, title: Den }, { type: tautulli, url: "http://t", key: k }, { type: clock, show: standby, replaces: [tautulli, Markets, Nowhere] }`);
    expect(candidates(page, 3)).toEqual([2, 0]);
  });

  it("falls back to every tile on the wall, the last listed first, skipping tickers, standby and off tiles", () => {
    const page = widgets(`{ type: clock }, { type: stocks, view: ticker, symbols: [AAPL] }, { type: clock, show: off }, { type: clock, show: standby }, { type: clock }, { type: clock, show: standby }`);
    expect(candidates(page, 5)).toEqual([4, 0]);
  });
});
