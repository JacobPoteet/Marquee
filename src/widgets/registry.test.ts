import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { providers } from "./providers.ts";
import { widgetTypes } from "./schemas.ts";
import { views } from "./views.ts";

describe("widget registry", () => {
  it("has a view for every widget type", () => {
    for (const type of widgetTypes) expect(views[type]?.component, type).toBeTypeOf("function");
  });

  it("registers every widget folder", () => {
    const root = new URL("./", import.meta.url);
    const folders = readdirSync(root).filter((name) => statSync(new URL(name, root)).isDirectory());
    expect(folders.sort()).toEqual([...widgetTypes].sort());
  });

  it("loads every widget's styles, and gives no class to two widgets", () => {
    const sheet = readFileSync(new URL("../client/styles.css", import.meta.url), "utf8");
    const owner = new Map<string, string>();
    for (const type of widgetTypes) {
      const file = new URL(`./${type}/${type}.css`, import.meta.url);
      if (!existsSync(file)) continue;
      // The habits' own styles come with their parts, which the daily page shows too.
      if (type !== "habits") expect(sheet, type).toContain(`"../widgets/${type}/${type}.css"`);
      const css = readFileSync(file, "utf8").replace(/\/\*[^]*?\*\//g, "").replace(/\{[^{}]*\}/g, "{}");
      for (const [, name] of css.matchAll(/\.([a-z][\w-]*)/g)) {
        // What a state or the frame is called, on any tile.
        if (/^(is|size|tile|sheet)(-|$)/.test(name!)) continue;
        expect(owner.get(name!) ?? type, `.${name}`).toBe(type);
        owner.set(name!, type);
      }
    }
  });

  it("only has providers for known types", () => {
    for (const type of Object.keys(providers)) expect(widgetTypes).toContain(type);
  });
});
