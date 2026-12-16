import { describe, expect, it } from "vitest";
import { parseConfig } from "../server/config.ts";
import type { DashboardConfig } from "../shared/schema.ts";
import { changedIds } from "./useConfigState.ts";

function config(text: string): DashboardConfig {
  const result = parseConfig(text, {});
  if (!result.ok) throw new Error(result.errors.join("; "));
  return result.config;
}

const page = (...widgets: string[]) => config(`pages:\n  - name: Home\n    widgets:\n${widgets.map((widget) => `      - ${widget}\n`).join("")}`);

describe("changedIds", () => {
  it("names the places whose widget moved, so a tile never shows another widget's data", () => {
    const clock = "{ type: clock, weather: { latitude: 40, longitude: -80 } }";
    const homelab = '{ type: homelab, services: [ { name: A, url: "http://a.lan/" } ] }';
    const search = "{ type: search }";
    expect(changedIds(page(clock, homelab, search), page(homelab, clock, search))).toEqual(["0.0", "0.1"]);
  });

  it("keeps the data of widgets that did not change, and has nothing to drop on the first config", () => {
    const clock = "{ type: clock }";
    expect(changedIds(page(clock, "{ type: search }"), page(clock, "{ type: search }"))).toEqual([]);
    expect(changedIds(null, page(clock))).toEqual([]);
    expect(changedIds(page(clock, "{ type: search }"), page(clock))).toEqual(["0.1"]);
  });
});
