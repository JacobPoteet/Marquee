import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { JournalData } from "../widgets/journal/schema.ts";
import { journalProvider } from "../widgets/journal/provider.ts";
import { DayOne, runner, type Run } from "./dayone.ts";
import { dayIn, Entries } from "./entries.ts";
import { blocksOf, wordsWritten } from "./entry-text.ts";
import { WidgetRuntime } from "./runtime.ts";
import { ConfigStore } from "./store.ts";

const NOW = "2026-07-04T16:00:00Z";
const wall = (widget = "") => `daily: { journal: Journal }\npages: [{ name: Home, widgets: [{ type: journal${widget} }] }]\n`;
type Written = { journal?: string; date: string; zone?: string; tag?: string | null; body?: string; more?: Record<string, unknown> };

const stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

async function setup(entries: Record<string, Written>, { text = wall(), fake = {} as object, wrap = (run: Run) => run } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "marquee-entries-"));
  writeFileSync(join(dir, "dashboard.yaml"), text);
  const pretend = (more: object) => writeFileSync(join(dir, "fake-dayone.json"), JSON.stringify({ entries: whole(entries), ...fake, ...more }));
  pretend({});
  const store = new ConfigStore(join(dir, "dashboard.yaml"), {});
  await store.reload();
  const dayone = new DayOne(wrap(runner({ ...process.env, MARQUEE_DAYONE: join(import.meta.dirname, "fake-dayone.ts"), DAYONE_CONFIG_DIR: dir })));
  const reader = new Entries(store, { dayone, now: () => Date.parse(NOW) });
  const widget = store.config!.pages[0]!.widgets[0]!;
  if (widget.type !== "journal") throw new Error("no journal");
  const look = () => journalProvider(reader).fetch(widget, new AbortController().signal, new Map()) as Promise<JournalData>;
  return { store, dayone, reader, widget, look, pretend };
}
const whole = (entries: Record<string, Written>) => Object.fromEntries(Object.entries(entries).map(([id, entry]) => [id, { journal: "j1", zone: "America/New_York", tag: null, body: "Words", ...entry }]));

describe("reading Day One", () => {
  it("counts the days, and finds this day in years past", async () => {
    const { look } = await setup({
      a: { date: "2026-07-04T12:00:00Z" },
      b: { date: "2026-07-03T12:00:00Z", body: "word ".repeat(260) },
      c: { date: "2025-07-04T12:00:00Z" },
      d: { date: "2022-07-04T12:00:00Z" },
      e: { date: "2024-07-05T12:00:00Z" },
    });
    const data = await look();
    expect(data).toMatchObject({ today: "2026-07-04", streak: 2, wrote: true, year: 2, memories: { kind: "day", days: ["2025-07-04", "2022-07-04"] }, behind: null });
    expect(data.days.slice(-3)).toBe("031");
  });

  it("reads more than one page of a long journal", async () => {
    const many = Object.fromEntries(Array.from({ length: 620 }, (_, i) => [`e${i}`, { date: new Date(Date.parse(NOW) - i * 86_400_000).toISOString() }]));
    const { look } = await setup(many);
    expect((await look()).streak).toBe(620);
  }, 20_000);

  it("gives a day's entries whole, in order, by the clock where they were written", async () => {
    const { reader } = await setup({
      late: { date: "2025-07-05T01:30:00Z", tag: "beach", body: "# Sand\n\nIn *everything*.\n\n![](dayone-moment://X)", more: { moments: [{ type: "image" }, { type: "photo" }, { type: "video" }] } },
      early: { date: "2025-07-04T10:15:00Z", zone: "Europe/Paris", body: "Up first" },
      other: { date: "2025-07-06T10:15:00Z" },
    });
    const found = await reader.read("0.journal", "2025-07-04", true);
    expect(found?.entries).toEqual([
      { time: "12:15", journal: null, tags: [], media: { photos: 0, videos: 0, audio: 0, files: 0 }, blocks: [{ kind: "text", runs: [{ text: "Up first" }] }] },
      { time: "21:30", journal: null, tags: ["beach"], media: { photos: 2, videos: 1, audio: 0, files: 0 }, blocks: [{ kind: "heading", runs: [{ text: "Sand" }] }, { kind: "text", gap: true, runs: [{ text: "In " }, { text: "everything", italic: true }, { text: "." }] }] },
    ]);
    expect(await reader.read("0.clock", "2025-07-04", true)).toBeNull();
  });

  it("never lets an entry's words, tags or errors into what every screen gets", async () => {
    const secret = "Zanzibar";
    const { store, reader, pretend } = await setup({ a: { date: "2026-07-04T12:00:00Z", tag: secret, body: `# ${secret}\n${secret}` }, b: { date: "2025-07-04T12:00:00Z", body: secret } });
    const runtime = new WidgetRuntime({ journal: journalProvider(reader) });
    stops.push(() => runtime.apply(null));
    runtime.apply(store.config);
    await expect.poll(() => runtime.states["0.journal"]?.status, { timeout: 10_000 }).toBe("ok");
    expect(runtime.states["0.journal"]!.data).toMatchObject({ streak: 1, memories: { days: ["2025-07-04"] } });
    expect(JSON.stringify(runtime.states)).not.toContain(secret);
    pretend({});
    const failing = new Entries(store, { dayone: new DayOne(async () => Promise.reject(new Error(secret))) });
    await expect(failing.history(store.config!.pages[0]!.widgets[0] as never)).rejects.toThrow(/^(?!.*Zanzibar)/);
  }, 15_000);

  it("does not pass on what Day One's tool said itself", async () => {
    const { look, pretend } = await setup({});
    pretend({ journals: [{ id: "gone", name: "Journal" }] });
    const loud = await setup({}, { wrap: (run) => (args) => run(args[1] === "entries" ? ["Zanzibar"] : args) });
    await expect(loud.look()).rejects.toThrow("could not read the journal");
    expect((await look()).streak).toBe(0);
  });

  it("leaves out what Day One hides: concealed journals, and those kept from streaks or On This Day", async () => {
    const entries = { a: { journal: "j1", date: "2026-07-04T12:00:00Z" }, b: { journal: "j1", date: "2025-07-04T12:00:00Z" } };
    const journals = (flags: object) => ({ fake: { journals: [{ id: "j1", name: "Journal", ...flags }] } });
    expect(await (await setup(entries, journals({ hide_streaks: true }))).look()).toMatchObject({ streak: 0, year: 0, memories: { days: ["2025-07-04"] } });
    const quiet = await setup(entries, journals({ hide_on_this_day: true }));
    expect(await quiet.look()).toMatchObject({ streak: 1, memories: null });
    expect((await quiet.reader.read("0.journal", "2025-07-04", true))?.entries).toEqual([]);
    expect((await quiet.reader.read("0.journal", "2025-07-04", false))?.entries).toHaveLength(1);
    await expect((await setup(entries, journals({ conceal: true }))).look()).rejects.toThrow("conceals");
  });

  it("reads the journals named, and says so when there is no such one", async () => {
    const entries = { a: { journal: "j1", date: "2026-07-04T12:00:00Z" }, b: { journal: "j2", date: "2026-07-03T12:00:00Z" } };
    const both = await setup(entries, { text: wall(", journals: [journal, j2], on_this_day: false") });
    expect(await both.look()).toMatchObject({ streak: 2, memories: null });
    expect((await both.reader.read("0.journal", "2026-07-03", false))?.entries[0]?.journal).toBe("Dreams");
    await expect((await setup(entries, { text: wall(", journals: [Work]") })).look()).rejects.toThrow("no journal called Work");
    await expect((await setup(entries, { text: wall().replace("daily: { journal: Journal }\n", "") })).look()).rejects.toThrow("settings");
  });

  it("looks again after a sync, and keeps the last map when one fails", async () => {
    const { reader, look, pretend } = await setup({ a: { date: "2026-07-04T12:00:00Z" } });
    const heard = vi.fn();
    reader.subscribe(heard);
    expect((await look()).streak).toBe(1);
    pretend({ entries: whole({ a: { date: "2026-07-04T12:00:00Z" }, phone: { date: "2026-07-03T12:00:00Z" } }) });
    expect((await look()).streak).toBe(1);
    expect(await reader.pull()).toBe(true);
    expect(heard).toHaveBeenCalledTimes(1);
    expect((await look()).streak).toBe(2);
  });

  it("says why entries are not coming in, over what it has", async () => {
    let out = false;
    const { reader, look } = await setup({ a: { date: "2026-07-04T12:00:00Z" } }, { wrap: (run) => (args, options) => (out && args[0] === "sync" ? runner({ PATH: "" })(args) : run(args, options)) });
    out = true;
    expect(await reader.pull()).toBe(false);
    expect(await look()).toMatchObject({ streak: 1, behind: expect.stringContaining("npm install") });
    out = false;
    expect(await reader.pull()).toBe(true);
    expect((await look()).behind).toBeNull();
  });

  it("runs one sync at a time, each from its own start", async () => {
    let running = 0;
    let most = 0;
    let ran = 0;
    const dayone = new DayOne(async () => {
      most = Math.max(most, ++running);
      await new Promise((done) => setTimeout(done, 10));
      running--;
      if (++ran === 1) throw new Error("no luck");
      return "";
    });
    const [first, second] = await Promise.allSettled([dayone.sync(), dayone.sync()]);
    expect([first.status, second.status, most, ran]).toEqual(["rejected", "fulfilled", 1, 2]);
  });
});

describe("the day an entry belongs to", () => {
  const at = Date.parse("2026-03-01T07:30:00Z");
  it("goes by the zone it was written in, and a late night is the day before", () => {
    expect(dayIn({ at, zone: "America/New_York", allDay: false }, "04:00")).toBe("2026-02-28");
    expect(dayIn({ at, zone: "Asia/Tokyo", allDay: false }, "04:00")).toBe("2026-03-01");
    expect(dayIn({ at, zone: null, allDay: false }, "04:00")).toBe("2026-03-01");
    expect(dayIn({ at: Date.parse("2026-03-01T05:00:00Z"), zone: "America/New_York", allDay: true }, "04:00")).toBe("2026-03-01");
    expect(dayIn({ at, zone: "Mars/Olympus", allDay: false }, "04:00")).toMatch(/^2026-0[23]-\d\d$/);
  });
});

describe("an entry's words", () => {
  const line = (text: string, attributes?: object) => ({ text, attributes });

  it("come from rich text, whole or as a string, line by line", () => {
    const richTextJSON = {
      nodes: [
        line("Trip\n", { line: { header: 1 } }),
        line("It was "),
        line("very", { bold: true, unknown: 1 }),
        line(" hot.\n\nThen rain.\n"),
        line("milk\n", { line: { listStyle: "numbered" } }),
        line("eggs\n", { line: { listStyle: "numbered" } }),
        line("done\n", { line: { listStyle: "checkbox", checked: true } }),
        { embeddedObjects: [{ type: "photo", identifier: "X" }] },
        { embeddedObjects: [{ type: "horizontalLineRule" }] },
        line("Someone else's words", { line: { quote: true } }),
      ],
    };
    const blocks = blocksOf({ body: "ignored", richTextJSON });
    expect(blocks).toEqual([
      { kind: "heading", runs: [{ text: "Trip" }] },
      { kind: "text", runs: [{ text: "It was " }, { text: "very", bold: true }, { text: " hot." }] },
      { kind: "text", gap: true, runs: [{ text: "Then rain." }] },
      { kind: "item", mark: "1.", runs: [{ text: "milk" }] },
      { kind: "item", mark: "2.", runs: [{ text: "eggs" }] },
      { kind: "item", mark: "☑", runs: [{ text: "done" }] },
      { kind: "rule", runs: [] },
      { kind: "quote", runs: [{ text: "Someone else's words" }] },
    ]);
    expect(wordsWritten(blocks)).toBe(10);
    expect(blocksOf({ richTextJSON: JSON.stringify(richTextJSON) })).toEqual(blocks);
  });

  it("come from Markdown when there is no rich text, and stay text whatever they hold", () => {
    expect(blocksOf({ body: "It\\'s 5 \\* 3\\.  \n**Bold _and_ more** snake_case_name\n> &nbsp;\n> quoted\n- [ ] tea\n3) three\n***\n<b onclick=x>hi</b> [a link](https://example.com)", richTextJSON: {} })).toEqual([
      { kind: "text", runs: [{ text: "It's 5 * 3." }] },
      { kind: "text", runs: [{ text: "Bold ", bold: true }, { text: "and", bold: true, italic: true }, { text: " more", bold: true }, { text: " snake_case_name" }] },
      { kind: "quote", gap: true, runs: [{ text: "quoted" }] },
      { kind: "item", mark: "☐", runs: [{ text: "tea" }] },
      { kind: "item", mark: "3.", runs: [{ text: "three" }] },
      { kind: "rule", runs: [] },
      { kind: "text", runs: [{ text: "<b onclick=x>hi</b> " }, { text: "a link" }] },
    ]);
  });

  it("are none for an entry with nothing it knows", () => {
    for (const richTextJSON of [null, "not json", { nodes: 4 }, { nodes: [null, { text: 3 }, { embeddedObjects: [null, { type: "song" }] }] }, []]) expect(blocksOf({ body: null, richTextJSON })).toEqual([]);
  });
});
