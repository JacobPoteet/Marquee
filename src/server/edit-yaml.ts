import { isMap, isSeq, parseDocument, type Document, type YAMLMap, type YAMLSeq } from "yaml";
import { z } from "zod";

// Every edit to dashboard.yaml goes through here. It works on the text through
// the yaml library's document model, so comments, key order and flow style
// survive, and ConfigStore.edit validates the result before it writes.

export type EditResult = { ok: true; text: string } | { ok: false; error: string };

// Runs one change on the document. `change` gives what is wrong, or nothing.
export function editYaml(text: string, change: (doc: Document) => string | null | undefined | void): EditResult {
  const doc: Document = parseDocument(text);
  if (doc.errors.length > 0) return { ok: false, error: "dashboard.yaml has a YAML error; fix it by hand first" };
  const problem = change(doc);
  // No line wrapping, so an entry written on one line stays on one line.
  return problem ? { ok: false, error: problem } : { ok: true, text: doc.toString({ lineWidth: 0 }) };
}

// The widget at a place in the file, or null when it is no longer this type.
export function widgetAt(doc: Document, page: number, widget: number, type: string): YAMLMap | null {
  const node = doc.getIn(["pages", page, "widgets", widget], true);
  return isMap(node) && node.get("type") === type ? node : null;
}

// Adding to, taking from and reordering a widget's list of names, such as a
// stock's symbols, from the list in its settings.
export const listEdit = <S extends z.ZodType>(entry: S) =>
  z.object({
    page: z.number().int().min(0),
    widget: z.number().int().min(0),
    op: z.discriminatedUnion("op", [
      z.object({ op: z.literal("add"), symbol: entry, index: z.number().int().min(0).optional() }),
      z.object({ op: z.literal("remove"), symbol: z.string() }),
      z.object({ op: z.literal("move"), symbol: z.string(), index: z.number().int().min(0) }),
    ]),
  });

type ListOp = { op: "add"; symbol: string; index?: number | undefined } | { op: "remove"; symbol: string } | { op: "move"; symbol: string; index: number };

// `find` says where an entry sits, since a file may spell one several ways.
export function editList(text: string, { page, widget, op }: { page: number; widget: number; op: ListOp }, list: { type: string; key: string; one: string; find: (items: YAMLSeq, symbol: string) => number }): EditResult {
  return editYaml(text, (doc) => {
    const node = widgetAt(doc, page, widget, list.type);
    if (!node) return `That widget is not a ${list.type} widget`;
    const items: unknown = node.get(list.key, true);
    if (!isSeq(items)) return `Edit this widget's ${list.key} in dashboard.yaml`;
    const at = list.find(items, op.symbol);
    if (op.op === "add") {
      if (at >= 0) return `${op.symbol} is already tracked`;
      items.items.splice(op.index ?? items.items.length, 0, doc.createNode(op.symbol));
      return null;
    }
    if (at < 0) return `${op.symbol} is not tracked`;
    if (op.op === "remove" && items.items.length === 1) return `Keep at least one ${list.one}`;
    const [moved] = items.items.splice(at, 1);
    if (op.op === "move") items.items.splice(op.index, 0, moved);
    return null;
  });
}
