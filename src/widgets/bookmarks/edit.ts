import { isMap, isScalar, isSeq, parseDocument, Scalar, visit, type Document, type YAMLMap, type YAMLSeq } from "yaml";
import { z } from "zod";

// Edits to a bookmarks widget, applied to the text of dashboard.yaml through
// the yaml library's document model. Only the nodes an edit touches change,
// so comments, key order and spacing elsewhere in the file survive.

const linkInput = z.object({
  name: z.string().trim().min(1).max(80),
  url: z.url({ protocol: /^https?$/ }),
  abbr: z.string().max(4).optional(),
  host: z.string().optional(),
  icon: z.url({ protocol: /^https?$/ }).optional(),
});

export const bookmarkEdit = z.object({
  page: z.number().int().min(0),
  widget: z.number().int().min(0),
  op: z.discriminatedUnion("op", [
    z.object({ op: z.literal("add"), group: z.string().trim().min(1).max(40), link: linkInput, index: z.number().int().min(0).optional() }),
    z.object({ op: z.literal("remove"), url: z.string() }),
    z.object({ op: z.literal("rename"), url: z.string(), name: z.string().trim().min(1).max(80) }),
    z.object({ op: z.literal("move"), url: z.string(), group: z.string().trim().min(1).max(40), index: z.number().int().min(0) }),
  ]),
});

export type BookmarkEdit = z.infer<typeof bookmarkEdit>;
export type EditResult = { ok: true; text: string } | { ok: false; error: string };

export function applyBookmarkEdit(text: string, edit: BookmarkEdit): EditResult {
  const doc = parseDocument(text);
  if (doc.errors.length > 0) return { ok: false, error: "dashboard.yaml has a YAML error; fix it by hand first" };

  const widget = doc.getIn(["pages", edit.page, "widgets", edit.widget], true);
  if (!isMap(widget) || widget.get("type") !== "bookmarks") return { ok: false, error: "That widget is not a bookmarks widget" };
  const existing: unknown = widget.get("groups", true);
  let seq: YAMLSeq;
  if (isSeq(existing)) {
    seq = existing;
  } else {
    seq = doc.createNode([]) as YAMLSeq;
    widget.set("groups", seq);
  }

  // Writing back a resolved ${NAME} would put the secret in the file, so
  // bookmarks that use placeholders stay hand-edited.
  if (usesPlaceholders(seq)) return { ok: false, error: "These bookmarks use ${...} placeholders; edit them in dashboard.yaml" };

  const op = edit.op;
  switch (op.op) {
    case "add": {
      if (find(seq, op.link.url)) return { ok: false, error: "That link is already a bookmark" };
      const links = groupLinks(doc, seq, op.group);
      insert(links, linkNode(doc, links, op.link), op.index);
      break;
    }
    case "remove": {
      const found = find(seq, op.url);
      if (!found) return { ok: false, error: "No bookmark has that link" };
      removeAt(seq, found);
      break;
    }
    case "rename": {
      const found = find(seq, op.url);
      if (!found) return { ok: false, error: "No bookmark has that link" };
      found.link.set("name", op.name);
      break;
    }
    case "move": {
      const found = find(seq, op.url);
      if (!found) return { ok: false, error: "No bookmark has that link" };
      const node = found.link;
      removeAt(seq, found);
      insert(groupLinks(doc, seq, op.group), node, op.index);
      break;
    }
  }
  // No line wrapping, so a one-line `{ name, url, icon }` entry stays on one line.
  return { ok: true, text: doc.toString({ lineWidth: 0 }) };
}

type Found = { group: YAMLMap; links: YAMLSeq; link: YAMLMap; index: number };

function find(groups: YAMLSeq, url: string): Found | null {
  for (const group of groups.items) {
    if (!isMap(group)) continue;
    const links = group.get("links", true);
    if (!isSeq(links)) continue;
    const index = links.items.findIndex((link) => isMap(link) && link.get("url") === url);
    if (index >= 0) return { group, links, link: links.items[index] as YAMLMap, index };
  }
  return null;
}

// Takes a link out of its group, and the group out of the list once it is empty,
// since the schema wants at least one link per group.
function removeAt(groups: YAMLSeq, found: Found): void {
  found.links.items.splice(found.index, 1);
  if (found.links.items.length === 0) groups.items.splice(groups.items.indexOf(found.group), 1);
}

// The links list of the named group, creating the group at the end if needed.
function groupLinks(doc: Document, groups: YAMLSeq, name: string): YAMLSeq {
  for (const group of groups.items) {
    if (isMap(group) && group.get("name") === name) {
      const links = group.get("links", true);
      if (isSeq(links)) return links;
      const created = doc.createNode([]) as YAMLSeq;
      group.set("links", created);
      return created;
    }
  }
  const group = doc.createNode({ name, links: [] }) as YAMLMap;
  groups.items.push(group);
  return group.get("links", true) as unknown as YAMLSeq;
}

// A new link written in the same style as its neighbours: one-line
// `{ name: ..., url: ... }` when they are, block style otherwise.
function linkNode(doc: Document, links: YAMLSeq, link: z.infer<typeof linkInput>): YAMLMap {
  // Key order as a person would write it: name, abbr, url, host, icon.
  const ordered = { name: link.name, ...(link.abbr ? { abbr: link.abbr } : {}), url: link.url, ...(link.host ? { host: link.host } : {}), ...(link.icon ? { icon: link.icon } : {}) };
  const node = doc.createNode(ordered) as YAMLMap;
  const neighbour = links.items.find(isMap);
  node.flow = neighbour ? Boolean(neighbour.flow) : true;
  // Quote web addresses, as the example file does.
  for (const key of ["url", "icon"]) {
    const value: unknown = node.get(key, true);
    if (isScalar(value)) value.type = Scalar.QUOTE_DOUBLE;
  }
  return node;
}

function insert(links: YAMLSeq, node: unknown, index: number | undefined): void {
  const at = index === undefined ? links.items.length : Math.min(index, links.items.length);
  links.items.splice(at, 0, node);
}

function usesPlaceholders(node: YAMLSeq): boolean {
  let found = false;
  visit(node, {
    Scalar(_, scalar) {
      if (isScalar(scalar) && typeof scalar.value === "string" && scalar.value.includes("${")) {
        found = true;
        return visit.BREAK;
      }
      return undefined;
    },
  });
  return found;
}
