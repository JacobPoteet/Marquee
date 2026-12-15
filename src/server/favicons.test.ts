import { describe, expect, it } from "vitest";
import { FaviconCache, iconCandidates } from "./favicons.ts";

const page = `<html><head>
  <link rel="mask-icon" href="/mask.svg" color="#000">
  <link rel="icon" href="/favicon-16.png" sizes="16x16">
  <link rel="icon" href="/favicon-32.png" sizes="32x32">
  <link rel=apple-touch-icon href="https://cdn.example.com/touch.png">
  <link rel="stylesheet" href="/site.css">
</head><body><link rel="icon" href="/late.png"></body></html>`;

describe("favicons", () => {
  it("ranks the icons a page lists: touch icon, then the largest, never a mask icon", () => {
    expect(iconCandidates(page, "https://example.com/some/page")).toEqual([
      "https://cdn.example.com/touch.png",
      "https://example.com/favicon-32.png",
      "https://example.com/favicon-16.png",
    ]);
  });

  it("takes the first icon that loads, falls back to /favicon.ico, and remembers both", async () => {
    const asked: string[] = [];
    const fetcher = (async (input: string | URL) => {
      const url = String(input);
      asked.push(url);
      if (url === "https://example.com/") return new Response('<head><link rel="icon" href="/missing.png"></head>', { headers: { "content-type": "text/html" } });
      if (url === "https://example.com/favicon.ico") return new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/x-icon" } });
      return new Response("nope", { status: 404 });
    }) as typeof fetch;
    const cache = new FaviconCache(fetcher);
    const icon = await cache.get("https://example.com/");
    expect(icon?.type).toBe("image/x-icon");
    expect(asked).toEqual(["https://example.com/", "https://example.com/missing.png", "https://example.com/apple-touch-icon.png", "https://example.com/favicon.ico"]);
    await cache.get("https://example.com/");
    expect(asked).toHaveLength(4);
  });

  it("turns down a page that answers with something other than an image", async () => {
    const fetcher = (async () => new Response("<html>login</html>", { headers: { "content-type": "text/html" } })) as unknown as typeof fetch;
    let now = 0;
    const cache = new FaviconCache(fetcher, () => now);
    expect(await cache.get("https://example.com/")).toBeNull();
    now = 1000;
    expect(await cache.get("https://example.com/")).toBeNull();
  });
});
