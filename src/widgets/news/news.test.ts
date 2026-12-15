import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseConfig } from "../../server/config.ts";
import type { WidgetOf } from "../schemas.ts";
import { decode, firstSentence, parseFeed } from "./feed.ts";
import { gather, mentions } from "./provider.ts";

const NOW = Date.UTC(2026, 11, 15, 1, 0);
const ago = (minutes: number) => new Date(NOW - minutes * 60_000);

const rss = (title: string, items: string) => `<?xml version="1.0"?><rss version="2.0"><channel><title>${title}</title><image><title>Logo</title></image>${items}</channel></rss>`;
const item = (title: string, link: string, when: Date | null, extra = "") =>
  `<item><title><![CDATA[${title}]]></title><link>${link}</link>${when ? `<pubDate>${when.toUTCString()}</pubDate>` : ""}${extra}</item>`;

const feeds: Record<string, string> = {
  "/yahoo": rss(
    "yahoo.com/news Top Stories",
    item("Putin tells G20 he's open to peace in Ukraine", "https://www.yahoo.com/news/putin-g20?.tsrc=rss", ago(3), "<source><![CDATA[Associated Press]]></source><description type=\"html\"><![CDATA[<p>DORAL, Fla. (AP) &#8212; Putin told the G20 on Monday that Moscow is open to talks. He faced criticism.</p>]]></description>") +
      item("Fed holds rates steady", "https://www.yahoo.com/news/fed", ago(90)) +
      item("An old story", "https://www.yahoo.com/news/old", ago(60 * 30)),
  ),
  "/npr": rss(
    "NPR Topics: News",
    item("Putin tells the G20 he is open to peace in Ukraine talks", "https://www.npr.org/putin", ago(20)) + item("No date here", "https://www.npr.org/undated", null),
  ),
  "/verge": `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title type="text">The Verge</title>
    <entry><title type="html"><![CDATA[Apple &amp; Google settle]]></title><link rel="replies" href="https://www.theverge.com/x#comments"/><link rel="alternate" type="text/html" href="https://www.theverge.com/apple-google"/><published>${ago(5).toISOString()}</published><summary>Both companies agreed on Monday. More follows.</summary></entry>
    <entry><title>Fed holds rates steady</title><link href="https://www.yahoo.com/news/fed?utm=verge"/><updated>${ago(60).toISOString()}</updated></entry></feed>`,
  // A local station that mixes in national stories, as WPXI and TribLive do.
  "/local": rss(
    "Local 11",
    item("Snow moves into the Pittsburgh area", "https://www.wpxi.com/news/local/snow-pittsburgh/AB", ago(4)) +
      item("Raccoon loose at a Florida daycare", "https://www.wpxi.com/news/trending/florida-raccoon/CD", ago(6)) +
      item("Kinkead launches bid for district attorney", "https://triblive.com/politics/kinkead/", ago(8), "<category><![CDATA[Politics]]></category><category><![CDATA[Local]]></category>") +
      item("Brunson wins AP athlete of the year", "https://triblive.com/sports/brunson/", ago(9), "<category>Sports</category><category>US-World</category>"),
  ),
  // A news search for a small town, as Google News gives it: headlines end
  // with the publisher, stories are days apart, and obituaries mix in.
  "/town": rss(
    "Millbrook - Google News",
    item("Water main break closes Millbrook Area High School - Local 11", "https://news.example/a", ago(60 * 50), "<source>Local 11</source>") +
      item("Jane Doe Obituary (2026) - Millbrook, PA - Legacy", "https://news.example/b", ago(60 * 30), "<source>Legacy</source>") +
      item("Goose on the loose in Millbrook sent home - The Tribune", "https://news.example/c", ago(60 * 100), "<source>The Tribune</source>"),
  ),
  "/html": "<!DOCTYPE html><html><body>Not found</body></html>",
};

let server: Server;
let base = "";

beforeAll(async () => {
  server = createServer((request, response) => {
    const body = feeds[request.url!];
    if (request.url === "/down") return response.writeHead(503).end();
    if (!body) return response.writeHead(404).end();
    response.writeHead(200, { "content-type": "application/xml" }).end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterAll(() => {
  server.close();
});

function widget(feedsYaml: string, fields = "") {
  const result = parseConfig(`pages: [{ name: Home, widgets: [{ type: news, feeds: ${feedsYaml}${fields} }] }]`, {});
  if (!result.ok) throw new Error(result.errors.join("; "));
  return result.config.pages[0]!.widgets[0] as WidgetOf<"news">;
}

const signal = () => new AbortController().signal;

describe("parseFeed", () => {
  it("reads RSS with CDATA, its channel title rather than the logo's, a publisher and a first sentence", () => {
    const feed = parseFeed(feeds["/yahoo"]!);
    expect(feed.title).toBe("yahoo.com/news Top Stories");
    expect(feed.entries[0]).toMatchObject({
      title: "Putin tells G20 he's open to peace in Ukraine",
      source: "Associated Press",
      summary: "DORAL, Fla. (AP) — Putin told the G20 on Monday that Moscow is open to talks.",
    });
  });

  it("reads Atom: the alternate link, entities in the title, published or updated", () => {
    const feed = parseFeed(feeds["/verge"]!);
    expect(feed.entries.map((e) => [e.title, e.link])).toEqual([
      ["Apple & Google settle", "https://www.theverge.com/apple-google"],
      ["Fed holds rates steady", "https://www.yahoo.com/news/fed?utm=verge"],
    ]);
    expect(feed.entries[1]!.published).toBe(ago(60).getTime());
  });

  it("reads RSS 1.0, and keeps only http and https links", () => {
    const feed = parseFeed(`<rdf:RDF><item><title>One</title><link>javascript:alert(1)</link><dc:date>2026-12-14T10:00:00Z</dc:date></item></rdf:RDF>`);
    expect(feed.entries[0]).toMatchObject({ title: "One", link: null, published: Date.parse("2026-12-14T10:00:00Z") });
  });

  it("refuses a page that is not a feed", () => {
    expect(() => parseFeed(feeds["/html"]!)).toThrow("Not an RSS or Atom feed");
  });

  it("decodes named and numeric entities and shortens a long first sentence", () => {
    expect(decode("Q&amp;A &#8220;now&#x201D; &rsquo;")).toBe("Q&A “now” ’");
    expect(firstSentence(`${"word ".repeat(60)}end.`)).toMatch(/…$/);
    expect(firstSentence("U.S. stocks rose on Monday. Then more.")).toBe("U.S. stocks rose on Monday.");
  });
});

describe("news provider", () => {
  it("merges one story from two feeds, newest first, and drops old and undated stories", async () => {
    const w = widget(`["${base}/yahoo", { url: "${base}/npr", name: NPR }, "${base}/verge"]`);
    const data = await gather(w, signal(), NOW);
    expect(data.stories.map((s) => s.title)).toEqual(["Apple & Google settle", "Putin tells the G20 he is open to peace in Ukraine talks", "Fed holds rates steady"]);
    // NPR had the story first; Yahoo's retelling names itself beside it.
    expect(data.stories[1]).toMatchObject({ source: "NPR", also: ["yahoo.com/news Top Stories"] });
    // Same link but for its query: one story.
    expect(data.stories[2]).toMatchObject({ source: "yahoo.com/news Top Stories", also: ["The Verge"] });
    expect(data.failed).toEqual([]);
  });

  it("lists a feed that failed and keeps the rest, failing only when all do", async () => {
    const data = await gather(widget(`["${base}/verge", { url: "${base}/down", name: Wire }, "${base}/html"]`), signal(), NOW);
    expect(data.stories).toHaveLength(2);
    expect(data.failed).toEqual([
      { name: "Wire", error: "Feed answered 503" },
      { name: "127.0.0.1", error: "Not an RSS or Atom feed" },
    ]);
    await expect(gather(widget(`["${base}/down"]`), signal(), NOW)).rejects.toThrow("Feed answered 503");
  });

  it("offers only stories from feeds allowed the top slot", async () => {
    const data = await gather(widget(`[{ url: "${base}/verge", top: false }, "${base}/npr"]`, ", max_age: 1"), signal(), NOW);
    expect(data.stories.map((s) => s.title)).toEqual(["Apple & Google settle", "Putin tells the G20 he is open to peace in Ukraine talks", "Fed holds rates steady"]);
    expect(data.topCandidates).toEqual([1]);
  });

  it("keeps only a feed's stories whose address or category matches `only`", async () => {
    const data = await gather(widget(`[{ url: "${base}/local", only: [/news/local/, local] }]`), signal(), NOW);
    expect(data.stories.map((s) => s.title)).toEqual(["Snow moves into the Pittsburgh area", "Kinkead launches bid for district attorney"]);
    const parsed = parseFeed(feeds["/local"]!);
    expect(parsed.entries[2]!.categories).toEqual(["Politics", "Local"]);
  });

  it("skips a feed's headlines by word, keeps its stories for its own max_age, drops the publisher from Google's headlines, and puts preferred places first", async () => {
    const data = await gather(widget(`[{ url: "${base}/local" }, { url: "${base}/town", skip: [obituary], max_age: 72 }]`, ", prefer: [Millbrook]"), signal(), NOW);
    // Two days old, the Millbrook story has lost its lead and sits by date.
    expect(data.stories.map((s) => s.title)).toEqual([
      "Snow moves into the Pittsburgh area",
      "Raccoon loose at a Florida daycare",
      "Kinkead launches bid for district attorney",
      "Brunson wins AP athlete of the year",
      "Water main break closes Millbrook Area High School",
    ]);
    // New, it leads.
    const fresh = await gather(widget(`[{ url: "${base}/local" }, { url: "${base}/town", skip: [obituary], max_age: 72 }]`, ", prefer: [Millbrook]"), signal(), NOW - 60 * 50 * 60_000 + 60 * 60_000);
    expect(fresh.stories[0]!.title).toBe("Water main break closes Millbrook Area High School");
    expect(data.stories[0]!.source).toBe("Local 11");
    // A part of a word is not a mention: Mill is not Millbrook.
    expect(mentions("Millbrook Area", ["Mill"])).toBe(false);
    expect(mentions("In Millbrook, a goose", ["millbrook"])).toBe(true);
  });

  it("needs at least one feed, and each must be a URL", () => {
    expect(parseConfig(`pages: [{ name: Home, widgets: [{ type: news, feeds: [] }] }]`, {}).ok).toBe(false);
    expect(parseConfig(`pages: [{ name: Home, widgets: [{ type: news, feeds: [cnn] }] }]`, {}).ok).toBe(false);
  });
});

describe("example", () => {
  it("parses the commented news block in config.example once uncommented", async () => {
    const { exampleWithWidget } = await import("../example.ts");
    const result = parseConfig(exampleWithWidget("news"), {});
    expect(result.ok && result.config.pages[0]!.widgets.some((w) => w.type === "news")).toBe(true);
  });
});
