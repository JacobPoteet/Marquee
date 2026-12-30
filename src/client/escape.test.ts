import { createElement, type ComponentType } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Widget } from "../shared/schema.ts";
import { ownOnly } from "../widgets/EditSheet.tsx";
import { AddForm, AddWidget } from "./AddWidget.tsx";
import { Writing } from "./daily/Writing.tsx";
import { newTimer } from "./daily/rules.ts";
import { onEscape, sheetOpened } from "./escape.ts";
import type { EditApi } from "./useEdit.ts";
import { AddPair } from "./Wallpapers.tsx";
import { WidgetsPanel } from "./WidgetMenu.tsx";

const button = (hidden = false) => ({ click: vi.fn(), closest: () => (hidden ? {} : null) });
// A page or a sheet, as far as Escape looks into one.
const holding = (...buttons: ReturnType<typeof button>[]) => ({ querySelectorAll: () => buttons, close: vi.fn() }) as unknown as HTMLDialogElement;
const press = (page: ParentNode, more: Partial<KeyboardEvent> = {}) => {
  const event = { key: "Escape", repeat: false, isComposing: false, defaultPrevented: false, preventDefault: vi.fn(), ...more };
  onEscape(event, page);
  return event.preventDefault;
};

describe("onEscape", () => {
  it("presses the innermost button in sight, and keeps the sheet from closing as well", () => {
    const [outer, inner, elsewhere] = [button(), button(), button(true)];
    expect(press(holding(outer, inner, elsewhere))).toHaveBeenCalled();
    expect(inner.click).toHaveBeenCalledOnce();
    expect(outer.click).not.toHaveBeenCalled();
    expect(elsewhere.click).not.toHaveBeenCalled();
  });

  it("goes to the sheet opened last, and closes one with no way back", () => {
    const [page, first] = [button(), button()];
    const [under, over] = [holding(first), holding()];
    const closeFirst = sheetOpened(under);
    const closeSecond = sheetOpened(over);
    expect(press(holding(page))).toHaveBeenCalled();
    expect(over.close).toHaveBeenCalledOnce();
    expect(under.close).not.toHaveBeenCalled();
    expect(first.click).not.toHaveBeenCalled();
    closeSecond();
    press(holding(page));
    expect(first.click).toHaveBeenCalledOnce();
    expect(page.click).not.toHaveBeenCalled();
    closeFirst();
    press(holding(page));
    expect(page.click).toHaveBeenCalledOnce();
  });

  it("goes back once however long it is held", () => {
    const back = button();
    expect(press(holding(back), { repeat: true })).toHaveBeenCalled();
    expect(back.click).not.toHaveBeenCalled();
  });

  it("leaves the key to a field that took it, and to text still being composed", () => {
    const back = button();
    press(holding(back), { defaultPrevented: true });
    press(holding(back), { isComposing: true });
    press(holding(back), { key: "Enter" });
    expect(back.click).not.toHaveBeenCalled();
  });
});

describe("ownOnly", () => {
  it("ignores the close of a sheet opened from this one", () => {
    const close = vi.fn();
    const [sheet, inner] = [new EventTarget(), new EventTarget()] as (EventTarget & Element)[];
    ownOnly(close)({ target: inner!, currentTarget: sheet! });
    expect(close).not.toHaveBeenCalled();
    ownOnly(close)({ target: sheet!, currentTarget: sheet! });
    expect(close).toHaveBeenCalledOnce();
  });
});

// The words, or the label, of each button Escape would press.
function takes(component: unknown, props: object): string[] {
  const html = renderToString(createElement(component as ComponentType<object>, props));
  return [...html.matchAll(/<button([^>]*data-escape[^>]*)>([^<]*)/g)].map(([, attributes, words]) => /aria-label="([^"]*)"/.exec(attributes!)?.[1] ?? words!);
}

describe("the screens inside a screen", () => {
  const edit = { enabled: true, unlocked: true } as EditApi;
  const widgets = [{ id: "0.clock", type: "clock", show: "always" }] as Widget[];
  const panel = { widgets, states: {}, hidden: new Set(), turns: null, edit, setup: { info: null }, settings: null, adding: null };

  it("each give Escape their back button", () => {
    expect(takes(AddWidget, { first: null, edit })).toEqual(["‹ Widgets"]);
    expect(takes(AddForm, { of: { type: "clock", name: "Clock", about: "", fields: [], start: {} }, edit })).toEqual(["‹ Add a widget"]);
    expect(takes(WidgetsPanel, { ...panel, settings: 0 })).toEqual(["‹ Widgets"]);
    expect(takes(AddPair, { busy: false })).toEqual(["Cancel"]);
    const daily = { timer: newTimer(10, Date.now()), info: null };
    expect(takes(Writing, { daily, config: { pages: [{ widgets }] }, states: {}, edit, journal: null })).toEqual(["Back to the passage"]);
  });

  it("leave the list of widgets to close with the sheet", () => {
    expect(takes(WidgetsPanel, panel)).toEqual([]);
  });
});
