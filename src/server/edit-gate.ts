import { createHash, timingSafeEqual } from "node:crypto";

// The edit code from MARQUEE_EDIT_CODE guards every change made from the wall.
// A browser that enters it gets a token derived from the code, so changing the
// code in .env (and restarting) signs every remembered browser out. The code
// itself never leaves the server.

const MAX_TRIES = 5;
const LOCK_MS = 60_000;
// Each lock in a row lasts twice as long as the last, up to an hour, so one
// device gets about 5 guesses an hour once it keeps missing.
const MAX_LOCK_MS = 60 * 60_000;
// A device that stops guessing starts clean after this long.
const FORGET_MS = 2 * MAX_LOCK_MS;
// Devices remembered at once; the oldest is forgotten first.
const MAX_CLIENTS = 1000;
// Below this many characters the code is easy to guess, and main.ts warns.
export const MIN_CODE_LENGTH = 8;

export type UnlockResult = { ok: true; token: string } | { ok: false; reason: "off" | "wrong" | "locked"; retryAfter?: number };

// Wrong codes are counted per device (its address as the server sees it), so
// someone guessing locks only themselves out, never the wall's owner.
type Client = { misses: number; locks: number; lockedUntil: number; seen: number };

export class EditGate {
  // Development only: no code, and every browser may edit.
  #open = false;
  #token: Buffer | null;
  #code: Buffer | null;
  #length: number;
  #clients = new Map<string, Client>();
  #now: () => number;

  constructor(code: string | undefined, now: () => number = Date.now) {
    const trimmed = code?.trim();
    this.#code = trimmed ? digest(`code\0${trimmed}`) : null;
    this.#token = trimmed ? digest(`marquee-edit\0${trimmed}`) : null;
    this.#length = trimmed?.length ?? 0;
    this.#now = now;
  }

  // A gate with no lock, for building the app on a machine you trust. Set
  // with MARQUEE_EDIT_OPEN in .env; take it out and the code applies again.
  static open(): EditGate {
    const gate = new EditGate(undefined);
    gate.#open = true;
    return gate;
  }

  get enabled(): boolean {
    return this.#open || this.#token !== null;
  }

  get isOpen(): boolean {
    return this.#open;
  }

  // True when editing is on with a code shorter than MIN_CODE_LENGTH.
  get weak(): boolean {
    return this.#token !== null && this.#length < MIN_CODE_LENGTH;
  }

  allows(token: string | undefined): boolean {
    if (this.#open) return true;
    if (!this.#token || !token) return false;
    const given = Buffer.from(token, "hex");
    return given.length === this.#token.length && timingSafeEqual(given, this.#token);
  }

  unlock(code: string, from = "unknown"): UnlockResult {
    if (this.#open) return { ok: true, token: "" };
    if (!this.#code || !this.#token) return { ok: false, reason: "off" };
    const now = this.#now();
    const client = this.#client(from, now);
    if (now < client.lockedUntil) return { ok: false, reason: "locked", retryAfter: Math.ceil((client.lockedUntil - now) / 1000) };
    if (!timingSafeEqual(digest(`code\0${code.trim()}`), this.#code)) {
      client.misses += 1;
      client.seen = now;
      if (client.misses >= MAX_TRIES) {
        const lock = Math.min(LOCK_MS * 2 ** client.locks, MAX_LOCK_MS);
        client.misses = 0;
        client.locks += 1;
        client.lockedUntil = now + lock;
        return { ok: false, reason: "locked", retryAfter: lock / 1000 };
      }
      return { ok: false, reason: "wrong" };
    }
    this.#clients.delete(from);
    return { ok: true, token: this.#token.toString("hex") };
  }

  #client(from: string, now: number): Client {
    let client = this.#clients.get(from);
    if (client && now >= client.lockedUntil && now - client.seen > FORGET_MS) {
      this.#clients.delete(from);
      client = undefined;
    }
    if (!client) {
      if (this.#clients.size >= MAX_CLIENTS) this.#clients.delete(this.#clients.keys().next().value!);
      client = { misses: 0, locks: 0, lockedUntil: 0, seen: now };
      this.#clients.set(from, client);
    }
    return client;
  }
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}
