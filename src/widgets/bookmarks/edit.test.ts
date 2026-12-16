import { describe, expect, it } from "vitest";
import { applyBookmarkEdit, type BookmarkEdit } from "./edit.ts";
import { parseConfig } from "../../server/config.ts";

const file = `# My wall
title: Marquee

pages:
  - name: Home
    widgets:
      - type: clock
      # The links I use every day
      - type: bookmarks
        size: wide
        groups:
          - name: Social
            links:
              - { name: HasanAbi, url: "https://www.twitch.tv/hasanabi" } # live most days
          - name: Finance
            links:
              - { name: Monarch, url: "https://app.monarchmoney.com" }
`;

function run(op: BookmarkEdit["op"], text = file): string {
  const result = applyBookmarkEdit(text, { page: 0, widget: 1, op });
  if (!result.ok) throw new Error(result.error);
  expect(parseConfig(result.text, {})).toMatchObject({ ok: true });
  return result.text;
}

function links(text: string): Array<[string, string[]]> {
  const parsed = parseConfig(text, {});
  if (!parsed.ok) throw new Error(parsed.errors.join("; "));
  const widget = parsed.config.pages[0]!.widgets[1]!;
  if (widget.type !== "bookmarks") throw new Error("not bookmarks");
  return widget.groups.map((group) => [group.name, group.links.map((link) => link.name)]);
}

describe("applyBookmarkEdit", () => {
  it("adds a link in the style of its neighbours and keeps the comments", () => {
    const text = run({ op: "add", group: "Finance", link: { name: "Vanguard", url: "https://investor.vanguard.com" } });
    expect(text).toContain('- { name: Vanguard, url: "https://investor.vanguard.com" }');
    expect(text).toContain("# My wall");
    expect(text).toContain("# The links I use every day");
    expect(text).toContain("# live most days");
    expect(links(text)).toEqual([["Social", ["HasanAbi"]], ["Finance", ["Monarch", "Vanguard"]]]);
  });

  it("keeps a long one-line entry on one line", () => {
    const link = { name: "GitHub", url: "https://github.com/", icon: "https://github.githubassets.com/favicons/favicon.svg" };
    const text = run({ op: "add", group: "Finance", link });
    expect(text).toContain('- { name: GitHub, url: "https://github.com/", icon: "https://github.githubassets.com/favicons/favicon.svg" }');
  });

  it("restores an abbreviation on undo", () => {
    const text = run({ op: "add", group: "Social", link: { name: "IPTorrents", abbr: "IPT", url: "https://iptorrents.com" } });
    expect(text).toContain('- { name: IPTorrents, abbr: IPT, url: "https://iptorrents.com" }');
  });

  it("keeps a display host through an add", () => {
    const text = run({ op: "add", group: "Social", link: { name: "Monarch", host: "monarch.com", url: "https://app.monarch.com/accounts?chartType=performance&timeframe=month" } });
    expect(text).toContain('host: monarch.com');
  });

  it("creates a group that does not exist yet", () => {
    const text = run({ op: "add", group: "Developer", link: { name: "GitHub", url: "https://github.com" } });
    expect(links(text).at(-1)).toEqual(["Developer", ["GitHub"]]);
  });

  it("inserts at an index", () => {
    const text = run({ op: "add", group: "Social", link: { name: "YouTube", url: "https://youtube.com" }, index: 0 });
    expect(links(text)[0]).toEqual(["Social", ["YouTube", "HasanAbi"]]);
  });

  it("refuses a link that is already a bookmark", () => {
    const result = applyBookmarkEdit(file, { page: 0, widget: 1, op: { op: "add", group: "Social", link: { name: "Again", url: "https://app.monarchmoney.com" } } });
    expect(result.ok).toBe(false);
  });

  it("renames a link", () => {
    expect(links(run({ op: "rename", url: "https://app.monarchmoney.com", name: "Budget" }))[1]).toEqual(["Finance", ["Budget"]]);
  });

  it("removes a link and drops the group it empties", () => {
    expect(links(run({ op: "remove", url: "https://app.monarchmoney.com" }))).toEqual([["Social", ["HasanAbi"]]]);
  });

  it("moves a link to another group", () => {
    const text = run({ op: "move", url: "https://www.twitch.tv/hasanabi", group: "Finance", index: 1 });
    expect(links(text)).toEqual([["Finance", ["Monarch", "HasanAbi"]]]);
  });

  it("refuses a widget that is not bookmarks", () => {
    const result = applyBookmarkEdit(file, { page: 0, widget: 0, op: { op: "remove", url: "x" } });
    expect(result.ok).toBe(false);
  });

  it("leaves bookmarks that use placeholders to hand edits", () => {
    const text = file.replace("https://app.monarchmoney.com", "${MONARCH_URL}");
    const result = applyBookmarkEdit(text, { page: 0, widget: 1, op: { op: "rename", url: "https://www.twitch.tv/hasanabi", name: "Hasan" } });
    expect(result).toMatchObject({ ok: false });
  });
});
