import type { Place } from "../shared/layout.ts";
import { levels, type Level } from "../widgets/provider.ts";

// The director decides which tile changes when. Each widget asks for a level
// (from its data, after the provider's rise and settle times); the director
// grants one change at a time per page, `gap` apart, so two tiles never
// resize together. An alert skips the line. When a page has been still for
// `idle`, it shows off a widget that has something worth showing, in turn,
// for `hold`, then puts it back. Every screen gets the granted levels, so
// they all move together.
//
// A widget that shows something else in place, without moving a tile (the
// markets' movers, the clock's forecast), takes its own turn every `turns`
// apart, for `hold`, whatever the rest of the page is doing: it needs no
// still wall and waits for no one. Turns on a page start `gap` apart, so two
// tiles never switch together.
//
// A standby widget waits off the wall and comes up for one of three reasons.
//
// Busy: it is granted a busy level. The director hands it an idle tile to
// take, the first of its `standby` candidates that is idle, quiet and not
// taken already. When that tile stops being idle, it gets its place back, and
// the standby widget takes another or, with none, the screens make room by
// shrinking quiet tiles.
//
// News, or its turn: it comes up as a guest, for `stay`. Guests sit in cells
// no tile uses, or borrow an idle tile's place, and nothing shrinks for them.
// News goes to the front of the line and may cut another guest's turn short;
// after that, whoever has been off the wall longest goes first. A guest whose
// turn is over stays until someone needs its room, except in a borrowed
// place, which goes back to its tile for as long again. One guest comes up at
// a time, and turns that push another out are a fifth of `stay` apart.

export type Want = {
  level: Level;
  spotlight: boolean;
  // What it shows off changes the tile in place, so it takes turns of its own.
  inPlace?: boolean;
  // Nothing worth looking at, so a standby widget may take the tile.
  idle?: boolean;
  // Set for a standby widget: the ids of the tiles it may take, in order.
  standby?: readonly string[];
  // For a standby widget: it has something worth a turn on the wall.
  turn?: boolean;
  // For a standby widget with something new: a number that changes with each
  // piece of news, so the same one never gets a second turn.
  news?: number;
};
export type Grant = { level: Level; spotlight: boolean; takes?: string; turn?: "new" | "turn"; seat?: Place; next?: number };
export type DirectorOptions = { gap: number; idle: number; hold: number; turns: number; stay?: number };

// Where a page's guests would sit, given the levels granted now: a seat for
// each one there is room for. A guest that has a seat keeps it while it can.
export type Seats = ReadonlyMap<string, { seat?: Place; takes?: string }>;
export type Room = (page: string, guests: Seats, granted: (id: string) => { level: Level; takes?: string }) => ReadonlyMap<string, Place>;

const NO_ROOM: Room = () => new Map();
const STAY = 15 * 60_000;

// A standby widget up without being busy. `news` is the piece it shows, until
// it has had its whole turn.
type Guest = { since: number; news?: number; seat?: Place; takes?: string };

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
  // In-place turns: the widgets showing theirs now, until when, and when
  // each widget's next turn is due.
  #turns = new Map<string, number>();
  #nextTurn = new Map<string, number>();
  #lastTurn = new Map<string, number>();
  // Standby widget id to the id of the idle tile it has taken.
  #takes = new Map<string, string>();
  // Standby widgets up for news or a turn, when each was last on the wall, and
  // the news each has shown.
  #guests = new Map<string, Guest>();
  #lastUp = new Map<string, number>();
  #told = new Map<string, number>();
  // When each page last had a guest come up, and each borrowed tile came back.
  #lastGuest = new Map<string, number>();
  #back = new Map<string, number>();
  #line = new Map<string, string[]>();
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
  step(wants: ReadonlyMap<string, Want>, now: number, room: Room = NO_ROOM): Map<string, Grant> {
    for (const id of [...this.#granted.keys()]) if (!wants.has(id)) this.#granted.delete(id);
    for (const id of [...this.#waiting.keys()]) if (!wants.has(id)) this.#waiting.delete(id);
    for (const id of [...this.#nextTurn.keys()]) if (!wants.has(id)) this.#nextTurn.delete(id);
    for (const id of [...this.#turns.keys()]) if (!wants.has(id)) this.#turns.delete(id);
    for (const map of [this.#guests, this.#lastUp, this.#told, this.#back]) for (const id of [...map.keys()]) if (!wants.has(id)) map.delete(id);

    const pages = new Map<string, string[]>();
    for (const id of wants.keys()) {
      const page = pageOf(id);
      pages.set(page, [...(pages.get(page) ?? []), id]);
    }
    for (const [page, ids] of pages) {
      this.#stepPage(page, ids, wants, now);
      this.#stepTurns(page, ids, wants, now);
    }
    for (const page of [...this.#spotlight.keys()]) if (!pages.has(page)) this.#spotlight.delete(page);
    this.#assignTakes(wants);
    for (const [page, ids] of pages) this.#stepGuests(page, ids, wants, now, room);

    return new Map(
      [...wants.keys()].map((id) => {
        const grant: Grant = { level: this.#granted.get(id) ?? "quiet", spotlight: this.#spotlight.get(pageOf(id))?.id === id || this.#turns.has(id) };
        const takes = this.#takes.get(id);
        if (takes) grant.takes = takes;
        const guest = this.#guests.get(id);
        if (guest) {
          grant.turn = guest.news === undefined ? "turn" : "new";
          if (guest.takes) grant.takes = guest.takes;
          else if (guest.seat) grant.seat = guest.seat;
        }
        const place = this.#line.get(pageOf(id))?.indexOf(id) ?? -1;
        if (place >= 0) grant.next = place + 1;
        return [id, grant];
      }),
    );
  }

  // Keeps each standby widget on the wall in an idle tile's place, and lets
  // a tile that is no longer idle have its place back.
  #assignTakes(wants: ReadonlyMap<string, Want>): void {
    const quiet = (id: string) => (this.#granted.get(id) ?? "quiet") === "quiet" && this.#spotlight.get(pageOf(id))?.id !== id && !this.#turns.has(id);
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

  // Tiles standby widgets have now, busy or up for a turn.
  #takenTiles(): Set<string> {
    return new Set([...this.#takes.values(), ...[...this.#guests.values()].flatMap((guest) => guest.takes ?? [])]);
  }

  // Ends turns, then lets at most one standby widget up.
  #stepGuests(page: string, ids: string[], wants: ReadonlyMap<string, Want>, now: number, room: Room): void {
    const { gap, stay = STAY } = this.#options;
    const quiet = (id: string) => (this.#granted.get(id) ?? "quiet") === "quiet" && this.#spotlight.get(page)?.id !== id && !this.#turns.has(id);
    const seats = (guests: Seats) => room(page, guests, (id) => ({ level: this.#granted.get(id) ?? "quiet", takes: this.#takes.get(id) }));
    const hasNews = (id: string) => wants.get(id)!.news !== undefined && this.#told.get(id) !== wants.get(id)!.news;
    const up = () => new Map(ids.flatMap((id) => (this.#guests.has(id) ? [[id, this.#guests.get(id)!] as const] : [])));
    const busyTakes = new Set(this.#takes.values());
    const lends = (tile: string) => wants.get(tile)?.idle === true && quiet(tile) && !busyTakes.has(tile);
    // A guest sent off before its turn is over keeps its old place in line.
    const leave = (id: string) => {
      const guest = this.#guests.get(id)!;
      if (now - guest.since >= stay) this.#lastUp.set(id, now);
      if (guest.takes) this.#back.set(guest.takes, now);
      this.#guests.delete(id);
    };

    for (const id of ids) if (wants.get(id)!.standby && !quiet(id)) this.#lastUp.set(id, now);

    for (const [id, guest] of up()) {
      const want = wants.get(id)!;
      const over = now - guest.since >= stay;
      if (over && guest.news !== undefined) {
        this.#told.set(id, guest.news);
        delete guest.news;
      }
      if (hasNews(id) && guest.news !== want.news) {
        guest.news = want.news!;
        guest.since = now;
      }
      const done = guest.takes !== undefined && (!lends(guest.takes) || (over && guest.news === undefined));
      if (!want.standby || !quiet(id) || !(want.turn || hasNews(id)) || done) leave(id);
    }
    const kept = seats(up());
    for (const [id, guest] of up()) {
      if (guest.takes) continue;
      const seat = kept.get(id);
      if (seat) guest.seat = seat;
      else leave(id);
    }

    const waiting = () => ids
      .filter((id) => {
        const want = wants.get(id)!;
        return want.standby && want.level === "quiet" && quiet(id) && !this.#guests.has(id) && (want.turn || hasNews(id));
      })
      .sort((a, b) => Number(hasNews(b)) - Number(hasNews(a)) || (this.#lastUp.get(a) ?? -1) - (this.#lastUp.get(b) ?? -1));
    this.#admit(waiting(), { page, now, gap, stay, seats, hasNews, lends, up, leave, wants });
    // Asked again, since whoever came up may have sent others back to wait.
    this.#line.set(page, waiting());
  }

  // The first in line there is room for. Only the one at the front, or one
  // with news, may push others out, so a small widget never jumps the line by
  // pushing, though it may fill a gap the first one is too big for.
  #admit(
    line: readonly string[],
    at: {
      page: string;
      now: number;
      gap: number;
      stay: number;
      seats: (guests: Seats) => ReadonlyMap<string, Place>;
      hasNews: (id: string) => boolean;
      lends: (tile: string) => boolean;
      up: () => Map<string, Guest>;
      leave: (id: string) => void;
      wants: ReadonlyMap<string, Want>;
    },
  ): void {
    const { page, now, gap, stay, seats, hasNews, lends, up, leave, wants } = at;
    const sinceGuest = now - (this.#lastGuest.get(page) ?? -Infinity);
    if (Math.min(sinceGuest, now - (this.#lastChange.get(page) ?? -Infinity)) < gap) return;
    const enter = (id: string, place: Pick<Guest, "seat" | "takes">) => {
      this.#guests.set(id, { since: now, ...(hasNews(id) && { news: wants.get(id)!.news! }), ...place });
      this.#lastGuest.set(page, now);
    };

    for (const [i, id] of line.entries()) {
      const news = hasNews(id);
      // The size it gets with the free room to itself, so it waits for that
      // rather than squeezing into a smaller gap.
      const size = seats(new Map([[id, {}]])).get(id)?.size;
      const seatBeside = (guests: Map<string, Guest>) => {
        const seat = seats(new Map<string, { seat?: Place; takes?: string }>([...guests, [id, {}]])).get(id);
        return seat && seat.size === size ? seat : undefined;
      };
      const guests = up();
      const free = seatBeside(guests);
      if (free) return enter(id, { seat: free });

      const taken = this.#takenTiles();
      const tile = wants.get(id)!.standby!.find((t) => t !== id && lends(t) && !taken.has(t) && (news || now - (this.#back.get(t) ?? -Infinity) >= stay));
      if (tile) return enter(id, { takes: tile });

      if (!size || !(news || (i === 0 && sinceGuest >= stay / 5))) continue;
      const out = [...guests]
        .filter(([, guest]) => guest.seat && guest.news === undefined && (news || now - guest.since >= stay))
        .sort((a, b) => a[1].since - b[1].since)
        .map(([other]) => other);
      const without = (gone: readonly string[]) => seatBeside(new Map([...guests].filter(([other]) => !gone.includes(other))));
      const enough = out.findIndex((_, n) => without(out.slice(0, n + 1)));
      if (enough < 0) continue;
      // Spare any whose cells turn out not to be needed.
      let gone = out.slice(0, enough + 1);
      for (const other of [...gone]) {
        const fewer = gone.filter((g) => g !== other);
        if (without(fewer)) gone = fewer;
      }
      const seat = without(gone)!;
      for (const other of gone) leave(other);
      return enter(id, { seat });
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
    const taken = this.#takenTiles();
    const able = ids.filter((id) => {
      const want = wants.get(id)!;
      return want.spotlight && !want.inPlace && granted(id) === "quiet" && !taken.has(id);
    });
    if (able.length === 0) return;
    const after = this.#lastShown.get(page);
    const start = after === undefined ? -1 : ids.indexOf(after);
    const pick = [...ids.slice(start + 1), ...ids.slice(0, start + 1)].find((id) => able.includes(id))!;
    this.#lastShown.set(page, pick);
    this.#spotlight.set(page, { id: pick, until: now + this.#options.hold });
    this.#granted.set(pick, "active");
    this.#lastChange.set(page, now);
  }

  // In-place turns. A turn ends when its time is up, when the widget has
  // nothing left to show, or when it gets busy or taken; the next is due
  // `turns` later. A widget's first turn is due `turns` after it first has
  // something to show.
  #stepTurns(page: string, ids: string[], wants: ReadonlyMap<string, Want>, now: number): void {
    const { turns, hold, gap } = this.#options;
    const taken = this.#takenTiles();
    const able = (id: string) => {
      const want = wants.get(id)!;
      return turns > 0 && want.spotlight && want.inPlace === true && (this.#granted.get(id) ?? "quiet") === "quiet" && !taken.has(id);
    };
    for (const id of ids) {
      const until = this.#turns.get(id);
      if (until !== undefined && (now >= until || !able(id))) {
        this.#turns.delete(id);
        this.#nextTurn.set(id, now + turns);
      }
    }
    const last = this.#lastTurn.get(page);
    if (last !== undefined && now - last < gap) return;
    for (const id of ids) {
      if (this.#turns.has(id) || !able(id)) continue;
      const due = this.#nextTurn.get(id);
      if (due === undefined) {
        this.#nextTurn.set(id, now + turns);
        continue;
      }
      if (now < due) continue;
      this.#turns.set(id, now + hold);
      this.#lastTurn.set(page, now);
      return;
    }
  }
}
