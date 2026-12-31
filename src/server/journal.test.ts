import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Daily } from "./daily.ts";
import { DayOne, envFor, findDayOne, markdownOf, quoteOf, tagOf, runner, type Run } from "./dayone.ts";
import { blocksOf, wordsWritten } from "./entry-text.ts";
import { epub, yearBook } from "./fake-epub.ts";
import { Journal } from "./journal.ts";
import { Proofreader, runner as claude } from "./proofread.ts";
import { ConfigStore } from "./store.ts";

const yaml = "daily: { journal: journal, tag: morning }\npages: [{ name: Home, widgets: [{ type: clock }] }]\n";
const DAY = "2026-07-04";
type Fake = { offline?: boolean; refuses?: boolean; signedOut?: boolean; entries?: Record<string, { journal: string; date: string; tag: string; body: string }>; queue?: unknown[]; sent?: string[] };

const open: Journal[] = [];
afterEach(() => {
  for (const journal of open.splice(0)) journal.close();
});

async function setup({ text = yaml, fake = {} as Fake, own = true, hold = 0 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "marquee-journal-"));
  const path = join(dir, "dashboard.yaml");
  writeFileSync(path, text);
  const known = join(dir, "fake-dayone.json");
  const pretend = (next: Fake) => writeFileSync(known, JSON.stringify({ ...told(), ...next }));
  const told = (): Fake => (existsSync(known) ? (JSON.parse(readFileSync(known, "utf8")) as Fake) : {});
  pretend(fake);
  const store = new ConfigStore(path, {});
  await store.reload();
  const daily = new Daily(store);
  const clock = { now: Date.parse("2026-07-04T11:30:00Z") };
  const start = () => {
    const journal = new Journal(store, daily, { own, dayone: new DayOne(runner({ ...process.env, MARQUEE_DAYONE: join(import.meta.dirname, "fake-dayone.ts"), DAYONE_CONFIG_DIR: dir })), proofreader: new Proofreader(claude({ ...process.env, MARQUEE_CLAUDE: join(import.meta.dirname, "fake-claude.ts"), CLAUDE_CONFIG_DIR: dir })), now: () => clock.now, hold });
    open.push(journal);
    return journal;
  };
  const kept = () => JSON.parse(readFileSync(join(dir, "journal.json"), "utf8")) as { pages: { text: string; state: string }[] };
  return { dir, store, daily, clock, journal: start(), start, pretend, told, kept };
}

describe("the journal", () => {
  it("keeps the words as they are typed, over a restart, and forgets a cleared page", async () => {
    const { journal, start, kept } = await setup();
    expect(await journal.keep(DAY, "The fog")).toEqual({ ok: true });
    await journal.keep(DAY, "The fog lifted");
    expect(await start().info(DAY)).toMatchObject({ text: "The fog lifted", sent: null });
    await journal.keep(DAY, "  ");
    expect(kept().pages).toEqual([]);
  });

  it("hands a page to Day One once, dated when it was begun, and drops the words only then", async () => {
    const { journal, told, kept } = await setup();
    await journal.keep(DAY, "The fog lifted.\nThen the birds.");
    expect(await journal.save(DAY)).toEqual({ ok: true });
    expect(kept().pages[0]).toMatchObject({ state: "held", text: "The fog lifted.\nThen the birds." });
    await journal.idle();
    expect(Object.values(told().entries!)).toEqual([{ journal: "j1", date: "2026-07-04T11:30:00.000Z", zone: expect.any(String), tag: "morning", body: "The fog lifted.  \nThen the birds." }]);
    expect(await journal.info(DAY)).toMatchObject({ text: "", sent: { state: "there", words: 6 } });
    expect(kept().pages[0]!.text).toBe("");
  });

  it("keeps what another window typed while the page was being saved", async () => {
    const { store, daily } = await setup();
    const sent: (string | undefined)[] = [];
    const run: Run = async (args, options) => {
      if (args[0] === "list") return JSON.stringify({ items: [{ id: "j1", name: "journal" }] });
      if (args[0] === "outbox") return JSON.stringify({ items: [] });
      if (args[0] !== "entry") return "";
      sent.push(options?.input);
      // Typed while Day One's tool is taking the page.
      await journal.keep(DAY, "The fog lifted");
      return JSON.stringify({ outbox_id: "o1" });
    };
    const journal = new Journal(store, daily, { dayone: new DayOne(run), hold: 0 });
    await journal.keep(DAY, "The fog");
    expect(await journal.save(DAY)).toEqual({ ok: true });
    await journal.idle();
    expect(sent).toEqual(["The fog"]);
    expect(await journal.info(DAY)).toMatchObject({ text: "The fog lifted", sent: { state: "there", words: 2 } });
  });

  it("holds a saved page back, so it can be opened again and saved as the same one entry", async () => {
    const { journal, clock, start, told, kept } = await setup({ hold: 60_000 });
    await journal.keep(DAY, "The fog lif");
    await journal.save(DAY);
    await journal.idle();
    expect(await journal.info(DAY)).toMatchObject({ text: "", sent: { state: "held", words: 3 } });
    expect(told().entries ?? {}).toEqual({});
    // A restart does not hurry it along.
    const again = start();
    await again.start();
    await again.idle();
    expect(told().entries ?? {}).toEqual({});
    expect(await again.reopen(DAY)).toEqual({ ok: true });
    expect(await again.info(DAY)).toMatchObject({ text: "The fog lif", sent: null });
    clock.now += 120_000;
    await again.keep(DAY, "The fog lifted");
    await again.save(DAY);
    clock.now += 60_000;
    // The next start sends what came due while Marquee was closed.
    const later = start();
    await later.start();
    await later.idle();
    expect(Object.values(told().entries!)).toMatchObject([{ date: "2026-07-04T11:30:00.000Z", body: "The fog lifted" }]);
    expect(kept().pages).toMatchObject([{ state: "there", text: "" }]);
  });

  it("says when Day One's copy has a new page, so the journal tile can look again", async () => {
    const { daily, store, dir } = await setup();
    const heard: number[] = [];
    const dayone = new DayOne(runner({ ...process.env, MARQUEE_DAYONE: join(import.meta.dirname, "fake-dayone.ts"), DAYONE_CONFIG_DIR: dir }));
    const journal = new Journal(store, daily, { dayone, hold: 0, sent: () => heard.push(1) });
    open.push(journal);
    await journal.keep(DAY, "New today");
    expect(heard).toHaveLength(0);
    await journal.save(DAY);
    await journal.idle();
    expect(heard).toHaveLength(1);
    expect(await dayone.entries("j1")).toMatchObject([{ words: 2 }]);
  });

  it("sends a held page by itself when its time comes", async () => {
    const { daily, store, dir, told } = await setup();
    const journal = new Journal(store, daily, { dayone: new DayOne(runner({ ...process.env, MARQUEE_DAYONE: join(import.meta.dirname, "fake-dayone.ts"), DAYONE_CONFIG_DIR: dir })), hold: 50 });
    open.push(journal);
    await journal.keep(DAY, "Off it goes");
    await journal.save(DAY);
    await expect.poll(async () => (await journal.info(DAY)).sent?.state, { timeout: 10_000 }).toBe("there");
    expect(told().sent).toHaveLength(1);
  }, 15_000);

  it("sends a held page whose time comes while the next send is being planned", async () => {
    const { daily, store } = await setup();
    const run: Run = async (args) => {
      if (args[0] === "list") return JSON.stringify({ items: [{ id: "j1", name: "journal" }] });
      if (args[0] === "outbox") return JSON.stringify({ items: [] });
      return args[0] === "entry" ? JSON.stringify({ outbox_id: "o1" }) : "";
    };
    // Every look at the clock finds it 1 ms on, so for one of these holds the
    // time comes between any two looks.
    for (let hold = 1; hold <= 12; hold++) {
      let now = Date.parse("2026-07-04T11:30:00Z");
      const journal = new Journal(store, daily, { own: true, dayone: new DayOne(run), now: () => now++, hold });
      open.push(journal);
      const day = `2026-07-${String(hold).padStart(2, "0")}`;
      await journal.keep(day, "Off it goes");
      await journal.save(day);
      await expect.poll(async () => (await journal.info(day)).sent?.state, { message: `held for ${hold} ms` }).toBe("there");
    }
  }, 15_000);

  it("does not open a page Day One may have, or one over another already begun", async () => {
    const { journal, clock } = await setup({ hold: 60_000 });
    await journal.keep(DAY, "First");
    await journal.save(DAY);
    await journal.keep(DAY, "Second");
    expect(await journal.reopen(DAY)).toMatchObject({ ok: false });
    expect(await journal.info(DAY)).toMatchObject({ text: "Second" });
    await journal.keep(DAY, "");
    clock.now += 60_000;
    expect(await journal.reopen(DAY)).toEqual({ ok: false, error: expect.stringContaining("on its way") });
  });

  it("keeps a held page Day One's tool cannot take when its time comes, with the reason", async () => {
    const { journal, clock, start, pretend, kept, told } = await setup({ hold: 60_000 });
    await journal.keep(DAY, "Still mine");
    await journal.save(DAY);
    pretend({ signedOut: true });
    clock.now += 60_000;
    const later = start();
    await later.start();
    await later.idle();
    expect((await later.info(DAY)).sent).toMatchObject({ state: "waiting", problem: expect.stringContaining("dayone setup") });
    expect(kept().pages[0]!.text).toBe("Still mine");
    pretend({ signedOut: false });
    const again = start();
    await again.start();
    await again.idle();
    expect((await again.info(DAY)).sent?.state).toBe("there");
    expect(Object.keys(told().entries!)).toHaveLength(1);
  });

  it("heads the entry with the passage's title, unless told not to", async () => {
    const { journal, daily, store, told } = await setup();
    await daily.addBook(yearBook());
    const title = (await daily.info(DAY)).passage!.title;
    await journal.keep(DAY, "One");
    await journal.save(DAY);
    await journal.idle();
    await store.edit((text) => ({ ok: true, text: text.replace("tag: morning", "heading: false") }));
    await journal.keep(DAY, "Two");
    await journal.save(DAY);
    await journal.idle();
    expect(Object.values(told().entries!).map((entry) => entry.body)).toEqual([`# ${title}\n\nOne`, "Two"]);
  });

  it("makes one entry a response to the passage when asked, over a restart, and the next one not", async () => {
    const { journal, daily, store, start, told } = await setup();
    await daily.addBook(yearBook());
    await store.edit((text) => ({ ok: true, text: text.replace("tag: morning", "tag: morning, heading: false") }));
    const { title } = (await daily.info(DAY)).passage!;
    await journal.keep(DAY, "I can do a window.", true);
    const again = start();
    expect(await again.info(DAY)).toMatchObject({ text: "I can do a window.", response: true });
    await again.save(DAY);
    await again.idle();
    expect(await again.info(DAY)).toMatchObject({ response: false, sent: { words: 5 } });
    await again.keep(DAY, "Two");
    await again.save(DAY);
    await again.idle();
    const [first, second] = Object.values(told().entries!).map((entry) => entry.body);
    // The book is how someone finds these again, so only they get its tag.
    expect(Object.values(told().entries!).map(({ tag }) => tag)).toEqual(["morning, yearofmornings", "morning"]);
    expect(first).toBe(`# ${title}\n\nI can do a window.\n\n> **${title}**  \n> From *A Year of Mornings* by N. \\& O. Body, July 4\n>\n> &nbsp;\n>\n> One plain thought.\n>\n> &nbsp;\n>\n> And another.`);
    expect(second).toBe("Two");
    // Read back, all of the quote is a quote and none of it the writer's.
    const read = blocksOf({ body: first });
    expect(read.filter(({ kind }) => kind === "quote").flatMap(({ runs }) => runs.map((run) => run.text)).join(" ")).toMatch(/From .*A Year of Mornings.* July 4/);
    expect(wordsWritten(read.filter(({ kind }) => kind !== "heading"))).toBe(5);
  });

  it("still saves the words when the passage has gone", async () => {
    const { journal, told } = await setup();
    await journal.keep(DAY, "Words", true);
    expect(await journal.save(DAY)).toEqual({ ok: true });
    await journal.idle();
    expect(Object.values(told().entries!)[0]!.body).toBe("Words");
  });

  it("reads a page kept before there were responses", async () => {
    const { dir, start, journal } = await setup();
    await journal.keep(DAY, "Old");
    const file = join(dir, "journal.json");
    writeFileSync(file, readFileSync(file, "utf8").replace(/ *"response": false,\n/, ""));
    expect(readFileSync(file, "utf8")).not.toContain("response");
    expect(await start().info(DAY)).toMatchObject({ text: "Old", response: false });
  });

  it("does not take a sync's word for it: offline, the page waits, and goes after a restart", async () => {
    const { journal, start, pretend, told, kept } = await setup({ fake: { offline: true } });
    await journal.keep(DAY, "No signal here");
    expect(await journal.save(DAY)).toEqual({ ok: true });
    await journal.idle();
    expect((await journal.info(DAY)).sent).toMatchObject({ state: "waiting", words: 3 });
    expect(kept().pages[0]!.text).toBe("No signal here");
    pretend({ offline: false });
    const again = start();
    await again.start();
    await again.idle();
    expect((await again.info(DAY)).sent?.state).toBe("there");
    expect(told().sent).toHaveLength(1);
  });

  it("keeps the words of a page Day One turned down, and tries again when asked", async () => {
    const { journal, pretend, kept } = await setup({ fake: { refuses: true } });
    await journal.keep(DAY, "Too honest");
    await journal.save(DAY);
    await journal.idle();
    expect((await journal.info(DAY)).sent).toMatchObject({ state: "refused", problem: "server rejected entry update" });
    expect(kept().pages[0]!.text).toBe("Too honest");
    pretend({ refuses: false });
    expect(await journal.retry(DAY)).toEqual({ ok: true });
    await journal.idle();
    expect((await journal.info(DAY)).sent?.state).toBe("there");
  });

  it("leaves the draft alone when Day One cannot take it, and says what to do", async () => {
    const { journal, store } = await setup({ fake: { signedOut: true } });
    await journal.keep(DAY, "Still mine");
    expect(await journal.save(DAY)).toEqual({ ok: false, error: expect.stringContaining("dayone setup") });
    expect(await journal.journals()).toEqual({ journals: [], problem: expect.stringContaining("dayone setup") });
    expect(await journal.info(DAY)).toMatchObject({ text: "Still mine", sent: null });
    expect(await journal.save("2026-07-05")).toEqual({ ok: false, error: "There is nothing to save yet" });
    const missing = new Journal(store, new Daily(store), { dayone: new DayOne(runner({ PATH: "" })) });
    await missing.info(DAY);
    expect(await missing.save(DAY)).toEqual({ ok: false, error: expect.stringContaining("npm install") });
  });

  it("corrects a page before it goes, when asked to, and says what changed", async () => {
    const { journal, told } = await setup({ text: yaml.replace("tag: morning", "proofread: true") });
    await journal.keep(DAY, "The cofee is already cold.", true);
    expect(await journal.proof(DAY)).toEqual({ text: "The coffee was already cold.", changes: [{ at: 4, from: "cofee", to: "coffee" }, { at: 10, from: "is", to: "was" }], problem: null });
    expect(await journal.info(DAY)).toMatchObject({ text: "The coffee was already cold.", response: true });
    await journal.save(DAY);
    await journal.idle();
    expect(Object.values(told().entries!)[0]!.body).toBe("The coffee was already cold.");
  });

  it("never has the day's passage corrected: not where the page quotes it, nor where the entry does", async () => {
    const { journal, told, daily, dir } = await setup({ text: yaml.replace("tag: morning", "proofread: true, book: book.epub") });
    const slips = "Teh wind is already high, and i go to the hills.";
    writeFileSync(join(dir, "book.epub"), epub([`<h2>July 4</h2><h2>Teh Hills</h2><p>${slips}</p><p>And another.</p>`]));
    expect((await daily.info(DAY)).passage!.title).toBe("Teh Hills");
    await journal.keep(DAY, `The cofee is good. “${slips}”`, true);
    expect((await journal.proof(DAY)).text).toBe(`The coffee is good. “${slips}”`);
    const { input } = JSON.parse(readFileSync(join(dir, "fake-claude-asked.json"), "utf8")) as { input: string };
    expect(input).not.toMatch(/wind|hills/i);
    await journal.save(DAY);
    await journal.idle();
    const { body } = Object.values(told().entries!)[0]!;
    expect(body).toMatch(/^# Teh Hills\n\nThe coffee is good/);
    expect(body).toContain(`> ${slips}`);
  });

  it("leaves a page as typed when not asked to correct it, when Claude cannot, or when it was typed on meanwhile", async () => {
    const off = await setup();
    await off.journal.keep(DAY, "The cofee");
    expect(await off.journal.proof(DAY)).toEqual({ text: "The cofee", changes: [], problem: null });

    const { journal, dir } = await setup({ text: yaml.replace("tag: morning", "proofread: true") });
    const pretend = (what: object) => writeFileSync(join(dir, "fake-claude.json"), JSON.stringify(what));
    await journal.keep(DAY, "The cofee");
    pretend({ signedOut: true });
    expect(await journal.proof(DAY)).toEqual({ text: "The cofee", changes: [], problem: expect.stringContaining("signed out") });
    expect(await journal.save(DAY)).toEqual({ ok: true });

    pretend({ slow: 300 });
    await journal.keep(DAY, "More cofee");
    const reading = journal.proof(DAY);
    await journal.keep(DAY, "More cofee please");
    expect(await reading).toEqual({ text: "More cofee please", changes: [], problem: null });
  });

  it("holds a page Claude could not check for longer, so it can be checked again, and sends it in the end", async () => {
    const { journal, start, dir, clock, told } = await setup({ text: yaml.replace("tag: morning", "proofread: true"), hold: 30_000 });
    const pretend = (what: object) => writeFileSync(join(dir, "fake-claude.json"), JSON.stringify(what));
    pretend({ signedOut: true });
    await journal.keep(DAY, "The cofee");
    await journal.proof(DAY);
    await journal.save(DAY);
    clock.now += 50 * 60_000;
    // Still there after a restart, with the reason.
    const again = start();
    await again.start();
    await again.idle();
    expect(await again.info(DAY)).toMatchObject({ sent: { state: "held", unread: expect.stringContaining("signed out") } });
    expect(told().entries ?? {}).toEqual({});

    // Signed in: checked, and held only as long as any other page.
    pretend({});
    expect(await again.reopen(DAY)).toEqual({ ok: true });
    expect((await again.proof(DAY)).text).toBe("The coffee");
    await again.save(DAY);
    expect((await again.info(DAY)).sent).toMatchObject({ state: "held", unread: null });
    clock.now += 31_000;
    const later = start();
    await later.start();
    await later.idle();
    expect(Object.values(told().entries!).map(({ body }) => body)).toEqual(["The coffee"]);

    // In a hurry: it goes at once, as it was typed.
    pretend({ signedOut: true });
    await later.keep(DAY, "Late for teh bus");
    await later.proof(DAY);
    await later.save(DAY);
    await later.idle();
    expect((await later.info(DAY)).sent).toMatchObject({ state: "held" });
    expect(await later.send(DAY)).toEqual({ ok: true });
    await later.idle();
    expect((await later.info(DAY)).sent).toMatchObject({ state: "there" });
    expect(Object.values(told().entries!).map(({ body }) => body)).toContain("Late for teh bus");

    // Nobody came back to this one, and it goes as it was typed.
    pretend({ signedOut: true });
    await later.keep(DAY, "More cofee");
    await later.proof(DAY);
    await later.save(DAY);
    clock.now += 61 * 60_000;
    const last = start();
    await last.start();
    await last.idle();
    expect(Object.values(told().entries!).map(({ body }) => body)).toContain("More cofee");
  });

  it("offers an earlier day's words that were never saved", async () => {
    const { journal } = await setup();
    await journal.keep("2026-07-03", "Fell asleep here");
    expect(await journal.info(DAY)).toMatchObject({ text: "", left: [{ day: "2026-07-03", words: 3 }] });
  });

  it("never writes over a file it cannot read, or beside the example", async () => {
    const { journal, dir } = await setup();
    writeFileSync(join(dir, "journal.json"), "{ half");
    expect(await journal.keep(DAY, "New")).toEqual({ ok: false, error: expect.stringContaining("damaged") });
    expect(readFileSync(join(dir, "journal.json"), "utf8")).toBe("{ half");
    const example = await setup({ own: false });
    expect(await example.journal.keep(DAY, "New")).toMatchObject({ ok: false });
    expect(existsSync(join(example.dir, "journal.json"))).toBe(false);
  });
});

describe("Day One's command line tool", () => {
  it("is found behind npm's script on Windows, even when the PATH lacks npm", () => {
    const exe = "C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\@dayone\\cli\\node_modules\\@dayone\\cli-win32-x64\\dayone.exe";
    expect(findDayOne({ Path: "C:\\Windows", APPDATA: "C:\\Users\\me\\AppData\\Roaming" }, "win32", (path) => path === exe)).toBe(exe);
    expect(findDayOne({ PATH: "/usr/bin:/opt/bin" }, "linux", (path) => path === "/opt/bin/dayone")).toBe("/opt/bin/dayone");
    expect(findDayOne({ PATH: "/usr/bin" }, "linux", () => false)).toBeNull();
  });

  it("is told none of Marquee's keys", () => {
    expect(envFor({ Path: "x", APPDATA: "y", GITHUB_TOKEN: "secret", MARQUEE_EDIT_CODE: "secret", DAYONE_CONFIG_DIR: "z" })).toEqual({ Path: "x", APPDATA: "y", DAYONE_CONFIG_DIR: "z", DAYONE_NO_UPDATE_NOTIFIER: "1" });
  });

  it("gets line breaks and indents that Markdown would lose", () => {
    expect(markdownOf("One\r\ntwo\n\n    three\n\tfour\n")).toBe("One  \ntwo\n\nthree  \nfour");
    expect(markdownOf("- a\n- b")).toBe("- a  \n- b");
  });

  it("names a tag after the book", () => {
    expect(tagOf("The Daily Dad")).toBe("dailydad");
    expect(tagOf("The Daily Dad: 366 Meditations on Parenting")).toBe("dailydad");
    expect(tagOf("A Father’s Year (2nd Edition)")).toBe("fathersyear");
    expect(tagOf("The")).toBe("the");
    expect(tagOf("…")).toBeNull();
  });

  it("quotes a passage whole, keeping its italics, lines and lists, and none of its stray marks", () => {
    const quote = quoteOf({
      title: "Small *steps*",
      epigraph: [[{ text: "Begin " }, { text: "small, ", italic: true }, { text: "then rest." }]],
      source: [{ text: "Anon" }],
      body: [
        { kind: "text", runs: [{ text: "5 * 3 [is]\nfifteen" }] },
        { kind: "item", runs: [{ text: "a cup" }] },
        { kind: "item", runs: [{ text: "a chair" }] },
        { kind: "text", runs: [{ text: "1. Not a list" }] },
        { kind: "text", runs: [{ text: " " }] },
      ],
    });
    const gap = ">\n> &nbsp;\n>";
    expect(quote.split("\n" + gap + "\n")).toEqual(["> **Small \\*steps\\***", "> Begin *small,* then rest.", "> Anon", "> 5 \\* 3 \\[is\\]  \n> fifteen", "> - a cup\n> - a chair", "> 1\\. Not a list"]);
  });
});
