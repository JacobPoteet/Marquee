import { isMap, isScalar, type YAMLSeq } from "yaml";
import { z } from "zod";
import { editList, listEdit, type EditResult } from "../../server/edit-yaml.ts";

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

export const stockEdit = listEdit(symbolText);

export type StockEdit = z.infer<typeof stockEdit>;

export function applyStockEdit(text: string, edit: StockEdit): EditResult {
  return editList(text, edit, { type: "stocks", key: "symbols", one: "symbol", find: indexOf });
}

// A symbol is a plain string or `{ symbol, label }`; Yahoo does not care about case.
function indexOf(symbols: YAMLSeq, symbol: string): number {
  const wanted = symbol.toUpperCase();
  return symbols.items.findIndex((item) => {
    const value = isScalar(item) ? item.value : isMap(item) ? item.get("symbol") : null;
    return typeof value === "string" && value.toUpperCase() === wanted;
  });
}
