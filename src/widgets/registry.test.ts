import { describe, expect, it } from "vitest";
import { readdirSync, statSync } from "node:fs";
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

  it("only has providers for known types", () => {
    for (const type of Object.keys(providers)) expect(widgetTypes).toContain(type);
  });
});
