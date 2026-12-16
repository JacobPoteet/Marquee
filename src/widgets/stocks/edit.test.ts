import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { applyStockEdit, stockEdit, type StockEdit } from "./edit.ts";

const file = `# My wall
pages:
  - name: Home
    widgets:
      - type: clock
      # Day change and sparkline.
      - type: stocks
        size: large
        symbols: [VTI, NVDA, { symbol: GOOG, label: Google }, AAPL]
`;

const run = (op: StockEdit["op"], text = file): string => {
  const result = applyStockEdit(text, { page: 0, widget: 1, op });
  if (!result.ok) throw new Error(result.error);
  return result.text;
};

const symbols = (text: string): unknown[] => (parse(text) as { pages: Array<{ widgets: Array<{ symbols: unknown[] }> }> }).pages[0]!.widgets[1]!.symbols;

describe("applyStockEdit", () => {
  it("adds a symbol at the end, as a flow list, leaving the rest alone", () => {
    const text = run({ op: "add", symbol: "QTUP" });
    // The yaml library pads flow lists, as it does the `{ name, url }` bookmarks.
    expect(text).toContain("symbols: [ VTI, NVDA, { symbol: GOOG, label: Google }, AAPL, QTUP ]");
    expect(text).toContain("# My wall");
    expect(text).toContain("# Day change and sparkline.");
  });

  it("adds at a position", () => {
    expect(symbols(run({ op: "add", symbol: "QTUP", index: 1 }))).toEqual(["VTI", "QTUP", "NVDA", { symbol: "GOOG", label: "Google" }, "AAPL"]);
  });

  it("refuses a symbol that is already tracked, whatever its case or form", () => {
    expect(applyStockEdit(file, { page: 0, widget: 1, op: { op: "add", symbol: "NVDA" } })).toEqual({ ok: false, error: "NVDA is already tracked" });
    expect(applyStockEdit(file, { page: 0, widget: 1, op: { op: "add", symbol: "GOOG" } }).ok).toBe(false);
  });

  it("removes a symbol, including one with a label", () => {
    expect(symbols(run({ op: "remove", symbol: "GOOG" }))).toEqual(["VTI", "NVDA", "AAPL"]);
  });

  it("keeps the last symbol", () => {
    const one = file.replace("[VTI, NVDA, { symbol: GOOG, label: Google }, AAPL]", "[VTI]");
    expect(applyStockEdit(one, { page: 0, widget: 1, op: { op: "remove", symbol: "VTI" } })).toEqual({ ok: false, error: "Keep at least one symbol" });
  });

  it("moves a symbol to a position", () => {
    expect(symbols(run({ op: "move", symbol: "AAPL", index: 0 }))).toEqual(["AAPL", "VTI", "NVDA", { symbol: "GOOG", label: "Google" }]);
    expect(symbols(run({ op: "move", symbol: "VTI", index: 3 }))).toEqual(["NVDA", { symbol: "GOOG", label: "Google" }, "AAPL", "VTI"]);
  });

  it("refuses a widget that is not stocks, and an unknown symbol", () => {
    expect(applyStockEdit(file, { page: 0, widget: 0, op: { op: "add", symbol: "X" } }).ok).toBe(false);
    expect(applyStockEdit(file, { page: 0, widget: 1, op: { op: "move", symbol: "TSLA", index: 0 } }).ok).toBe(false);
  });

  it("reads a symbol as Yahoo writes it", () => {
    const parsed = (symbol: string) => stockEdit.safeParse({ page: 0, widget: 1, op: { op: "add", symbol } });
    expect(parsed(" qtup ").data?.op).toEqual({ op: "add", symbol: "QTUP" });
    expect(parsed("^gspc").success).toBe(true);
    expect(parsed("BTC-USD").success).toBe(true);
    expect(parsed("no spaces").success).toBe(false);
    expect(parsed("").success).toBe(false);
  });
});
