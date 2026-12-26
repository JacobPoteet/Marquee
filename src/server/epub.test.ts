import { describe, expect, it } from "vitest";
import { epub, yearBook, zip } from "./fake-epub.ts";
import { blocksOf, dateIn, passageFor, readDailyBook } from "./epub.ts";

const text = (runs: { text: string }[]) => runs.map((run) => run.text).join("");

describe("readDailyBook", () => {
  it("finds a passage for every date, and lends February 28's to a leap day", () => {
    const book = readDailyBook(yearBook());
    expect(book).toMatchObject({ title: "A Year of Mornings", author: "N. & O. Body" });
    expect(book.passages.size).toBe(365);
    expect(passageFor(book, "2026-07-04")?.title).toBe("Day 4 of July");
    expect(passageFor(book, "2028-02-29")?.title).toBe("Day 28 of February");
  });

  it("reads a title, an epigraph with its source, italics, quotes and lists", () => {
    const page = `<h2 class="num">April 3 <span epub:type="pagebreak" id="p1"/></h2><h2>Start <i>small</i></h2>
      <blockquote><p class="epigraph">A little&nbsp;every day.</p><p class="source">—An <em>old</em> saying</p></blockquote>
      <p>First&#8217;s <i>best</i>, they
        say.<sup><a href="#n1">1</a></sup></p><blockquote><p>One line<br/>and the next</p></blockquote><ul><li>Then this</li></ul>`;
    const passage = readDailyBook(epub([page])).passages.get("04-03")!;
    expect(passage.title).toBe("Start small");
    expect(passage.epigraph.map(text)).toEqual(["A little every day."]);
    expect(passage.source).toEqual([{ text: "An " }, { text: "old", italic: true }, { text: " saying" }]);
    expect(passage.body).toEqual([
      { kind: "text", runs: [{ text: "First’s " }, { text: "best", italic: true }, { text: ", they say." }] },
      { kind: "quote", runs: [{ text: "One line\nand the next" }] },
      { kind: "item", runs: [{ text: "Then this" }] },
    ]);
  });

  it("splits a file holding many days, and skips a contents page and a month's own page", () => {
    const contents = `<ul><li><a>January 1</a></li><li><a>January 2</a></li></ul>`;
    const month = `<p class="day">January 1st</p><p class="title">First light</p><p>Get up slowly today.</p><p class="day">January 2nd</p><p>SECOND THOUGHT</p><p>Try it again.</p><h1>FEBRUARY</h1><p>Patience</p>`;
    const { passages } = readDailyBook(epub([contents, month]));
    expect([...passages.keys()]).toEqual(["01-01", "01-02"]);
    expect(passages.get("01-01")).toMatchObject({ title: "First light", body: [{ runs: [{ text: "Get up slowly today." }] }] });
    expect(passages.get("01-02")).toMatchObject({ title: "SECOND THOUGHT", body: [{ kind: "text" }] });
  });

  it("says plainly what is wrong with a file it cannot use", () => {
    expect(() => readDailyBook(Buffer.from("hello"))).toThrow("not an EPUB");
    expect(() => readDailyBook(zip({ "a.txt": "hi" }))).toThrow("not an EPUB");
    expect(() => readDailyBook(epub(["<h1>Chapter One</h1><p>It was a dark night.</p>"]))).toThrow("No dated passages");
    expect(() => readDailyBook(epub(["<p>\u0001</p>"], { extra: { "META-INF/rights.xml": "<rights/>" } }))).toThrow("locked");
  });

  it("survives a file cut short", () => {
    const whole = yearBook();
    for (const share of [0.2, 0.6, 0.99]) expect(() => readDailyBook(whole.subarray(0, Math.floor(whole.length * share)))).toThrow("not an EPUB");
  });
});

describe("dateIn", () => {
  const heading = (value: string) => dateIn({ heading: true, text: value })?.date;
  it("reads the ways a book writes a date", () => {
    for (const form of ["April 3", "APRIL 3", "April 3rd", "3 April", "3rd of April", "Apr. 3", "Friday, April 3"]) expect(heading(form)).toBe("04-03");
    expect(dateIn({ heading: true, text: "May 9: Rest" })).toEqual({ date: "05-09", title: "Rest" });
    expect(heading("February 30")).toBeUndefined();
    expect(heading("April")).toBeUndefined();
    expect(heading("Chapter 3")).toBeUndefined();
  });

  it("leaves a sentence that starts with a date alone", () => {
    expect(dateIn({ heading: false, text: "April 3 was a cold day." })).toBeNull();
    expect(dateIn({ heading: false, text: "May 12 people agree?" })).toBeNull();
  });
});

describe("blocksOf", () => {
  it("drops scripts, comments and styles, and never lets markup through", () => {
    const blocks = blocksOf(`<body><!-- <p>no</p> --><script>alert(1)</script><p>a &lt;b&gt; c</p><p> </p></body>`);
    expect(blocks.map((block) => text(block.runs))).toEqual(["a <b> c"]);
  });
});
