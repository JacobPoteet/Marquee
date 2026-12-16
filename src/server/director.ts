import { levels, type Level } from "../widgets/provider.ts";

// The director decides which tile changes when. Each widget asks for a level
// (from its data, after the provider's rise and settle times); the director
// grants one change at a time per page, `gap` apart, so two tiles never
// resize together. An alert skips the line. When a page has been still for
// `idle`, it shows off a widget that has something worth showing, in turn,
// for `hold`, then puts it back. Every screen gets the granted levels, so
// they all move together.
//
// A standby widget is on the wall only while it is granted a busy level. The
// director then hands it an idle tile to take, the first of its `standby`
// candidates that is idle, quiet and not taken already. When that tile stops
// being idle, it gets its place back, and the standby widget takes another
// or, with none, the screens make room by shrinking quiet tiles.

export type Want = {
  level: Level;
  spotlight: boolean;
  // Nothing worth looking at, so a standby widget may take the tile.
  idle?: boolean;
  // Set for a standby widget: the ids of the tiles it may take, in order.
  standby?: readonly string[];
};
export type Grant = { level: Level; spotlight: boolean; takes?: string };
export type DirectorOptions = { gap: number; idle: number; hold: number };

const rank = (level: Level) => levels.indexOf(level);
const pageOf = (id: string) => id.slice(0, id.indexOf("."));

export class Director {
  #options: DirectorOptions;
  #granted = new Map<string, Level>();
  // When each widget began asking for something it has not been granted.
  #waiting = new Map<string, number>();
  #lastChange = new Map<string, number>();
  #spotlight = new Map<string, { id: string; until: number }>();
  // The widget each page showed off last, so the next turn goes to another.
  #lastShown = new Map<string, string>();
  // Standby widget id to the id of the idle tile it has taken.
  #takes = new Map<string, string>();
  #started: number;

  constructor(options: DirectorOptions, now: number) {
    this.#options = options;
    this.#started = now;
  }

  set options(options: DirectorOptions) {
    this.#options = options;
  }

  // The granted level of every widget asked about, given what each wants now.
  // A widget missing from `wants` is forgotten.
  step(wants: ReadonlyMap<string, Want>, now: number): Map<string, Grant> {
    for (const id of [...this.#granted.keys()]) if (!wants.has(id)) this.#granted.delete(id);
    for (const id of [...this.#waiting.keys()]) if (!wants.has(id)) this.#waiting.delete(id);

    const pages = new Map<string, string[]>();
    for (const id of wants.keys()) {
      const page = pageOf(id);
      pages.set(page, [...(pages.get(page) ?? []), id]);
    }
    for (const [page, ids] of pages) this.#stepPage(page, ids, wants, now);
    for (const page of [...this.#spotlight.keys()]) if (!pages.has(page)) this.#spotlight.delete(page);
    this.#assignTakes(wants);

    return new Map(
      [...wants.keys()].map((id) => {
        const grant: Grant = { level: this.#granted.get(id) ?? "quiet", spotlight: this.#spotlight.get(pageOf(id))?.id === id };
        const takes = this.#takes.get(id);
        if (takes) grant.takes = takes;
        return [id, grant];
      }),
    );
  }

  // Keeps each standby widget on the wall in an idle tile's place, and lets
  // a tile that is no longer idle have its place back.
  #assignTakes(wants: ReadonlyMap<string, Want>): void {
    const quiet = (id: string) => (this.#granted.get(id) ?? "quiet") === "quiet" && this.#spotlight.get(pageOf(id))?.id !== id;
    const free = (id: string) => wants.get(id)?.idle === true && quiet(id);
    for (const [id, taken] of [...this.#takes]) {
      const want = wants.get(id);
      if (!want?.standby || quiet(id) || !free(taken)) this.#takes.delete(id);
    }
    for (const [id, want] of wants) {
      if (!want.standby || quiet(id) || this.#takes.has(id)) continue;
      const used = new Set(this.#takes.values());
      const pick = want.standby.find((candidate) => candidate !== id && !used.has(candidate) && free(candidate));
      if (pick) this.#takes.set(id, pick);
    }
  }

  #stepPage(page: string, ids: string[], wants: ReadonlyMap<string, Want>, now: number): void {
    const granted = (id: string) => this.#granted.get(id) ?? "quiet";
    const change = (id: string, level: Level) => {
      if (level === "quiet") this.#granted.delete(id);
      else this.#granted.set(id, level);
      this.#waiting.delete(id);
      this.#lastChange.set(page, now);
    };
    const since = this.#lastChange.get(page);
    const ready = since === undefined || now - since >= this.#options.gap;

    // An alert goes up at once, however recent the last change.
    for (const id of ids) {
      if (wants.get(id)!.level === "alert" && granted(id) !== "alert") change(id, "alert");
    }

    const show = this.#spotlight.get(page);
    const pending = ids.filter((id) => wants.get(id)!.level !== granted(id) && show?.id !== id);
    for (const id of pending) if (!this.#waiting.has(id)) this.#waiting.set(id, now);
    for (const id of ids) if (!pending.includes(id)) this.#waiting.delete(id);

    // A spotlight ends when its time is up, when its widget has nothing left
    // to show, or when another widget asks to grow.
    if (show) {
      const want = wants.get(show.id);
      const asked = pending.some((id) => rank(wants.get(id)!.level) > rank(granted(id)));
      if (!want || now >= show.until || !want.spotlight || asked) {
        this.#spotlight.delete(page);
        if (want && want.level !== granted(show.id)) {
          change(show.id, want.level);
        } else if (want) {
          this.#lastChange.set(page, now);
        }
        return;
      }
      return;
    }

    if (!ready) return;

    // The longest wait goes first.
    const next = pending.sort((a, b) => this.#waiting.get(a)! - this.#waiting.get(b)!)[0];
    if (next) {
      change(next, wants.get(next)!.level);
      return;
    }

    // Still for long enough: show off the next widget that has something. A
    // tile that is busy and holding still, such as a long stream, counts as
    // still; it is never the one shown off.
    if (this.#options.idle <= 0) return;
    if (now - (since ?? this.#started) < this.#options.idle) return;
    const taken = new Set(this.#takes.values());
    const able = ids.filter((id) => wants.get(id)!.spotlight && granted(id) === "quiet" && !taken.has(id));
    if (able.length === 0) return;
    const after = this.#lastShown.get(page);
    const start = after === undefined ? -1 : ids.indexOf(after);
    const pick = [...ids.slice(start + 1), ...ids.slice(0, start + 1)].find((id) => able.includes(id))!;
    this.#lastShown.set(page, pick);
    this.#spotlight.set(page, { id: pick, until: now + this.#options.hold });
    this.#granted.set(pick, "active");
    this.#lastChange.set(page, now);
  }
}
