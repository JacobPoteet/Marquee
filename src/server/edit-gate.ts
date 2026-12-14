import { createHash, timingSafeEqual } from "node:crypto";

// The edit code from MARQUEE_EDIT_CODE guards every change made from the wall.
// A browser that enters it gets a token derived from the code, so changing the
// code in .env (and restarting) signs every remembered browser out. The code
// itself never leaves the server.

const MAX_TRIES = 5;
const LOCK_MS = 60_000;

export type UnlockResult = { ok: true; token: string } | { ok: false; reason: "off" | "wrong" | "locked"; retryAfter?: number };

export class EditGate {
  #token: Buffer | null;
  #code: Buffer | null;
  #misses = 0;
  #lockedUntil = 0;
  #now: () => number;

  constructor(code: string | undefined, now: () => number = Date.now) {
    const trimmed = code?.trim();
    this.#code = trimmed ? digest(`code\0${trimmed}`) : null;
    this.#token = trimmed ? digest(`marquee-edit\0${trimmed}`) : null;
    this.#now = now;
  }

  get enabled(): boolean {
    return this.#token !== null;
  }

  allows(token: string | undefined): boolean {
    if (!this.#token || !token) return false;
    const given = Buffer.from(token, "hex");
    return given.length === this.#token.length && timingSafeEqual(given, this.#token);
  }

  unlock(code: string): UnlockResult {
    if (!this.#code || !this.#token) return { ok: false, reason: "off" };
    const now = this.#now();
    if (now < this.#lockedUntil) return { ok: false, reason: "locked", retryAfter: Math.ceil((this.#lockedUntil - now) / 1000) };
    if (!timingSafeEqual(digest(`code\0${code.trim()}`), this.#code)) {
      this.#misses += 1;
      if (this.#misses >= MAX_TRIES) {
        this.#misses = 0;
        this.#lockedUntil = now + LOCK_MS;
        return { ok: false, reason: "locked", retryAfter: LOCK_MS / 1000 };
      }
      return { ok: false, reason: "wrong" };
    }
    this.#misses = 0;
    return { ok: true, token: this.#token.toString("hex") };
  }
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}
