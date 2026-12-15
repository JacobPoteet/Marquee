import { describe, expect, it } from "vitest";
import { parseConfig } from "../../server/config.ts";
import type { Widget } from "../schemas.ts";
import { engineName, match, placesOn, searchUrl } from "./match.ts";

function page(widgets: string): Widget[] {
  const result = parseConfig(`pages: [{ name: Home, widgets: [${widgets.replace(/\s+/g, " ")}] }]`, {});
  if (!result.ok) throw new Error(result.errors.join("; "));
  return result.config.pages[0]!.widgets;
}

const wall = page(`
  { type: bookmarks, groups: [
    { name: Money, links: [{ name: Monarch, url: "https://app.monarchmoney.com" }, { name: Fidelity, url: "https://fidelity.com" }] },
    { name: Watch, links: [{ name: HasanAbi, url: "https://twitch.tv/hasanabi" }, { name: Plex Web, url: "https://app.plex.tv" }] } ] },
  { type: homelab, services: [{ name: Sonarr, url: "http://sonarr.lan:8989" }, { name: Home Assistant, url: "http://ha.lan:8123" }, { name: Monarch, url: "https://app.monarchmoney.com" }] },
  { type: pihole, url: "http://pi.hole" },
  { type: search }
`);

describe("places", () => {
  it("collects bookmarks, homelab services and tiles that link to their app, once each", () => {
    expect(placesOn(wall).map((p) => `${p.name} (${p.kind})`)).toEqual([
      "Monarch (Money)",
      "Fidelity (Money)",
      "HasanAbi (Watch)",
      "Plex Web (Watch)",
      "Sonarr (Homelab)",
      "Home Assistant (Homelab)",
      "Pi-hole (Tile)",
    ]);
  });

  it("ranks a name that starts with the words, then a word that does, then any that contain them", () => {
    const places = placesOn(wall);
    expect(match(places, "pl").map((p) => p.name)).toEqual(["Plex Web"]);
    expect(match(places, "ho").map((p) => p.name)).toEqual(["Home Assistant", "Pi-hole"]);
    expect(match(places, "son").map((p) => p.name)).toEqual(["Sonarr"]);
    expect(match(places, "arr").map((p) => p.name)).toEqual(["Sonarr"]);
    // One letter matches only at the start of a word: "a" skips HasanAbi.
    expect(match(places, "a").map((p) => p.name)).toEqual(["Home Assistant"]);
    expect(match(places, "  ")).toEqual([]);
    expect(match(places, "zzz")).toEqual([]);
  });
});

describe("engines", () => {
  it("builds a search URL for a named or custom engine, with the words encoded", () => {
    expect(searchUrl("google", " tax & fees ")).toBe("https://www.google.com/search?q=tax%20%26%20fees");
    expect(searchUrl("https://search.lan/?q={query}&safe=1", "a/b")).toBe("https://search.lan/?q=a%2Fb&safe=1");
    expect(engineName("duckduckgo")).toBe("DuckDuckGo");
    expect(engineName("https://www.search.lan/?q={query}")).toBe("search.lan");
    expect(engineName("https://search.lan/?q={query}", "SearXNG")).toBe("SearXNG");
  });

  it("refuses a custom engine with no {query}", () => {
    expect(parseConfig(`pages: [{ name: Home, widgets: [{ type: search, engine: "https://search.lan/" }] }]`, {}).ok).toBe(false);
    expect(page(`{ type: search, engine: "https://search.lan/?q={query}" }`)[0]).toMatchObject({ engine: "https://search.lan/?q={query}", new_tab: true });
  });
});

describe("example", () => {
  it("parses the commented search block in config.example once uncommented", async () => {
    const { exampleWithWidget } = await import("../example.ts");
    const result = parseConfig(exampleWithWidget("search"), {});
    expect(result.ok && result.config.pages[0]!.widgets.some((w) => w.type === "search")).toBe(true);
  });
});
