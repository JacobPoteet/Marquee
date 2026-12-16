import { isMap, isScalar, isSeq, parseDocument, type YAMLSeq } from "yaml";
import { z } from "zod";
import type { EditResult } from "../bookmarks/edit.ts";

// Edits to a stocks widget's symbols, applied to the text of dashboard.yaml
// through the yaml library's document model, so comments, key order and the
// `[VTI, NVDA]` flow style survive.

// A symbol as Yahoo Finance writes it: AAPL, ^GSPC, BTC-USD, BRK-B, 7203.T.
const symbolText = z
  .string()
  .trim()
  .min(1)
  .max(20)
  .regex(/^[A-Za-z0-9^.=-]+$/, "A symbol has letters, digits and ^ . = - only")
  .transform((symbol) => symbol.toUpperCase());

export const stockEdit = z.object({
  page: z.number().int().min(0),
  widget: z.number().int().min(0),
  op: z.discriminatedUnion("op", [
    z.object({ op: z.literal("add"), symbol: symbolText, index: z.number().int().min(0).optional() }),
    z.object({ op: z.literal("remove"), symbol: z.string() }),
    z.object({ op: z.literal("move"), symbol: z.string(), index: z.number().int().min(0) }),
  ]),
});

export type StockEdit = z.infer<typeof stockEdit>;

export function applyStockEdit(text: string, edit: StockEdit): EditResult {
  const doc = parseDocument(text);
  if (doc.errors.length > 0) return { ok: false, error: "dashboard.yaml has a YAML error; fix it by hand first" };

  const widget = doc.getIn(["pages", edit.page, "widgets", edit.widget], true);
  if (!isMap(widget) || widget.get("type") !== "stocks") return { ok: false, error: "That widget is not a stocks widget" };
  const symbols: unknown = widget.get("symbols", true);
  if (!isSeq(symbols)) return { ok: false, error: "Edit this widget's symbols in dashboard.yaml" };

  const op = edit.op;
  switch (op.op) {
    case "add": {
      if (indexOf(symbols, op.symbol) >= 0) return { ok: false, error: `${op.symbol} is already tracked` };
      const at = Math.min(op.index ?? symbols.items.length, symbols.items.length);
      symbols.items.splice(at, 0, doc.createNode(op.symbol));
      break;
    }
    case "remove": {
      const at = indexOf(symbols, op.symbol);
      if (at < 0) return { ok: false, error: `${op.symbol} is not tracked` };
      if (symbols.items.length === 1) return { ok: false, error: "Keep at least one symbol" };
      symbols.items.splice(at, 1);
      break;
    }
    case "move": {
      const at = indexOf(symbols, op.symbol);
      if (at < 0) return { ok: false, error: `${op.symbol} is not tracked` };
      const [node] = symbols.items.splice(at, 1);
      symbols.items.splice(Math.min(op.index, symbols.items.length), 0, node);
      break;
    }
  }
  return { ok: true, text: doc.toString({ lineWidth: 0 }) };
}

// A symbol is a plain string or `{ symbol, label }`; Yahoo does not care about case.
function indexOf(symbols: YAMLSeq, symbol: string): number {
  const wanted = symbol.toUpperCase();
  return symbols.items.findIndex((item) => {
    const value = isScalar(item) ? item.value : isMap(item) ? item.get("symbol") : null;
    return typeof value === "string" && value.toUpperCase() === wanted;
  });
}
