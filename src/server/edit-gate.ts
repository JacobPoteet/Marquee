import { createHash, timingSafeEqual } from "node:crypto";

// The edit code from MARQUEE_EDIT_CODE guards every change made from the wall.
// A browser that enters it gets a token derived from the code, so changing the
// code in .env signs every remembered browser out. The code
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

export type GateOptions = {
  // Trust a browser on this machine without the code. The desktop app turns
  // it on: its own window is the only browser on the loopback address. Never
  // on a server behind a reverse proxy, where every request comes from loopback.
  local?: boolean;
};

export class EditGate {
  // Development only: no code, and every browser may edit.
  #open = false;
  #local: boolean;
  #token: Buffer | null = null;
  #code: Buffer | null = null;
  #length = 0;
  #clients = new Map<string, Client>();
  #now: () => number;

  constructor(code: string | undefined, now: () => number = Date.now, options: GateOptions = {}) {
    this.#local = options.local ?? false;
    this.#now = now;
    this.setCode(code);
  }

  // Takes a new code, or none, from .env.
  setCode(code: string | undefined): void {
    const trimmed = code?.trim();
    this.#code = trimmed ? digest(`code\0${trimmed}`) : null;
    this.#token = trimmed ? digest(`marquee-edit\0${trimmed}`) : null;
    this.#length = trimmed?.length ?? 0;
  }

  // A gate with no lock, for building the app on a machine you trust. Set
  // with MARQUEE_EDIT_OPEN in .env; take it out and the code applies again.
  static open(): EditGate {
    const gate = new EditGate(undefined);
    gate.#open = true;
    return gate;
  }

  get enabled(): boolean {
    return this.#open || this.#local || this.#token !== null;
  }

  // True when browsers on this machine may edit with no code.
  get trustsLocal(): boolean {
    return this.#local;
  }

  get isOpen(): boolean {
    return this.#open;
  }

  // True when editing is on with a code shorter than MIN_CODE_LENGTH.
  get weak(): boolean {
    return this.#token !== null && this.#length < MIN_CODE_LENGTH;
  }

  // `from` is the browser's address as the server sees it.
  allows(token: string | undefined, from?: string): boolean {
    if (this.#open) return true;
    if (this.#local && from !== undefined && isLoopback(from)) return true;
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

// 127.0.0.0/8 and ::1, also as IPv4-mapped IPv6 (::ffff:127.0.0.1).
export function isLoopback(address: string): boolean {
  const v4 = address.startsWith("::ffff:") ? address.slice(7) : address;
  return v4 === "::1" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(v4);
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}
