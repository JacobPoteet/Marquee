import { readFileSync } from "node:fs";
import { createElement, type ComponentType } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { events, sample, type EventName, type Switches } from "../../site/demo/data.ts";
import type { EditApi } from "../client/useEdit.ts";
import { parseConfig } from "../server/config.ts";
import type { Widget } from "../shared/schema.ts";
import { shapes, tileSizes } from "./placement.ts";
import type { ProtectData } from "./protect/schema.ts";
import type { WidgetState } from "./provider.ts";
import { providers } from "./providers.ts";
import { widgetTypes, type WidgetType } from "./schemas.ts";
import { views, type ViewProps } from "./views.ts";

// Draws every tile at every size it takes: with nothing yet, on a quiet day, as
// each thing happens, and with all of them at once, from the demo wall's sample data. A
// new widget type fails here until it has some.

const extra = `
      - { type: bookmarks, groups: [{ name: Links, links: [{ name: GitHub, url: "https://github.com" }] }] }
      - { type: search }
      - { type: protect, url: "https://console.lan", key: demo }
      - { type: lunchspecial, url: "https://lunch.lan", password: demo }
`;

function wall(): Widget[] {
  const demo = readFileSync(new URL("../../site/demo/dashboard.yaml", import.meta.url), "utf8");
  const result = parseConfig(`${demo.trimEnd()}\n${extra}`, {});
  if (!result.ok) throw new Error(result.errors.join("; "));
  return result.config.pages[0]!.widgets;
}

const NOW = Date.now();
const names = Object.keys(events) as EventName[];
const during = (...on: EventName[]) => Object.fromEntries(names.map((name) => [name, on.includes(name) ? NOW - 60_000 : null])) as Switches;
const scenes: [string, Switches][] = [["quiet", during()], ...names.map((name): [string, Switches] => [name, during(name)]), ["all at once", during(...names)]];

const cameras = (busy: boolean): ProtectData => ({
  featured: "a",
  cameras: [
    { id: "a", name: "Door", online: true, snapshot: "a-1", ...(busy ? { event: { kind: "ring", start: new Date(NOW).toISOString() } } : {}) },
    { id: "b", name: "Yard", online: false, snapshot: null },
  ],
});

const dataOf = (widget: Widget, on: Switches): unknown => (widget.type === "protect" ? cameras(on.outage !== null) : sample(widget, on, NOW, new Map()));

const edit = { enabled: true, unlocked: true } as EditApi;

function draw(widget: Widget, state: WidgetState | undefined, widgets: readonly Widget[]): string {
  const view = views[widget.type];
  const props = { widget, state, title: view.title ?? "", page: 0, index: 0, widgets, states: state ? { [widget.id]: state } : {}, edit } as ViewProps<WidgetType>;
  return [view.component, view.aside].map((part) => (part ? renderToString(createElement(part as ComponentType<ViewProps<WidgetType>>, props)) : "")).join("");
}

// The words on the tile, without its markup.
const words = (html: string) => html.replace(/<style[^]*?<\/style>/g, "").replace(/<[^>]+>/g, " ");

describe("every tile", () => {
  const widgets = wall();
  const types = widgetTypes.filter((type) => type !== "unready");

  it.each(types)("draws %s", (type) => {
    const widget = widgets.find((candidate) => candidate.type === type);
    expect(widget, `Give ${type} a place in site/demo/dashboard.yaml, or in this test`).toBeDefined();
    for (const size of shapes[type] ?? tileSizes) {
      const sized = { ...widget!, size } as Widget;
      expect(() => draw(sized, undefined, widgets), `${size}, no data yet`).not.toThrow();
      if (!providers[type]) {
        expect(draw(sized, undefined, widgets), size).not.toBe("");
        continue;
      }
      for (const [scene, on] of scenes) {
        const html = draw(sized, { status: "ok", every: 60_000, updatedAt: new Date(NOW).toISOString(), level: scene === "quiet" ? "quiet" : "active", data: dataOf(widget!, on) }, widgets);
        expect(html, `${size}, ${scene}`).not.toBe("");
        expect(words(html), `${size}, ${scene}`).not.toMatch(/\b(undefined|NaN|Invalid Date)\b|\[object/);
      }
    }
  });
});
