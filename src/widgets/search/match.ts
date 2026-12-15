import type { Widget } from "../schemas.ts";
import { engines } from "./schema.ts";

// Somewhere on the wall a search can open: a bookmark, a homelab service, or
// a tile that links to its app.
export type Place = { name: string; url: string; kind: string };

export function placesOn(widgets: readonly Widget[]): Place[] {
  const places: Place[] = [];
  const seen = new Set<string>();
  const add = (name: string, url: string, kind: string) => {
    const key = `${name.toLowerCase()}|${url}`;
    if (!name || !/^https?:/i.test(url) || seen.has(key)) return;
    seen.add(key);
    places.push({ name, url, kind });
  };
  for (const widget of widgets) {
    if (widget.type === "bookmarks") for (const group of widget.groups) for (const link of group.links) add(link.name, link.url, group.name);
    else if (widget.type === "homelab") for (const service of widget.services) add(service.name, service.url, "Homelab");
    else if ("url" in widget && typeof widget.url === "string") add(widget.title ?? defaultName(widget.type), widget.url, "Tile");
  }
  return places;
}

const defaultName = (type: string) => ({ pihole: "Pi-hole", proxmox: "Proxmox", tautulli: "Plex" })[type] ?? type;

// Places whose name starts with the words, then those with a word that
// starts with them, then any that contain them. Best first, at most `most`.
export function match(places: readonly Place[], query: string, most = 6): Place[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const scored = places.flatMap((place) => {
    const name = place.name.toLowerCase();
    // One letter inside a word matches nearly everything, so it needs two.
    const score = name.startsWith(q) ? 3 : name.split(/[\s\-_.]+/).some((w) => w.startsWith(q)) ? 2 : q.length > 1 && name.includes(q) ? 1 : 0;
    return score ? [{ place, score }] : [];
  });
  scored.sort((a, b) => b.score - a.score || a.place.name.length - b.place.name.length || a.place.name.localeCompare(b.place.name));
  return scored.slice(0, most).map((s) => s.place);
}

export function searchUrl(engine: string, query: string): string {
  const template = engine in engines ? engines[engine as keyof typeof engines].url : engine;
  return template.replace("{query}", encodeURIComponent(query.trim()));
}

export function engineName(engine: string, custom?: string): string {
  if (engine in engines) return engines[engine as keyof typeof engines].name;
  if (custom) return custom;
  try {
    return new URL(engine.replace("{query}", "")).hostname.replace(/^www\./, "");
  } catch {
    return "the web";
  }
}
