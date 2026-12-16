import { describe, expect, it } from "vitest";
import { EditGate, isLoopback } from "./edit-gate.ts";
import { extractPreview } from "./preview.ts";

describe("EditGate", () => {
  it("is off without a code", () => {
    const gate = new EditGate(undefined);
    expect(gate.enabled).toBe(false);
    expect(gate.unlock("anything")).toEqual({ ok: false, reason: "off" });
    expect(gate.allows("00")).toBe(false);
  });

  it("lets every browser edit, with no code, when open", () => {
    const gate = EditGate.open();
    expect(gate.enabled).toBe(true);
    expect(gate.isOpen).toBe(true);
    expect(gate.weak).toBe(false);
    expect(gate.allows(undefined)).toBe(true);
    expect(gate.unlock("").ok).toBe(true);
    expect(new EditGate("a long enough code").isOpen).toBe(false);
  });

  it("trusts this machine with no code only when told to", () => {
    const local = new EditGate(undefined, Date.now, { local: true });
    expect(local.enabled).toBe(true);
    expect(local.trustsLocal).toBe(true);
    expect(local.allows(undefined, "127.0.0.1")).toBe(true);
    expect(local.allows(undefined, "::ffff:127.0.0.1")).toBe(true);
    expect(local.allows(undefined, "::1")).toBe(true);
    expect(local.allows(undefined, "192.168.1.20")).toBe(false);
    expect(local.allows(undefined)).toBe(false);
    expect(local.unlock("anything", "192.168.1.20")).toEqual({ ok: false, reason: "off" });
    expect(new EditGate(undefined).allows(undefined, "127.0.0.1")).toBe(false);
  });

  it("still takes the code from other devices when it trusts this machine", () => {
    const gate = new EditGate("a long enough code", Date.now, { local: true });
    const result = gate.unlock("a long enough code", "192.168.1.20");
    if (!result.ok) throw new Error("unlock failed");
    expect(gate.allows(result.token, "192.168.1.20")).toBe(true);
    expect(gate.allows(undefined, "192.168.1.20")).toBe(false);
  });

  it("knows a loopback address", () => {
    expect(isLoopback("127.0.0.1")).toBe(true);
    expect(isLoopback("127.4.5.6")).toBe(true);
    expect(isLoopback("::1")).toBe(true);
    expect(isLoopback("::ffff:127.0.0.1")).toBe(true);
    expect(isLoopback("::ffff:10.0.0.1")).toBe(false);
    expect(isLoopback("1270.0.0.1")).toBe(false);
    expect(isLoopback("unknown")).toBe(false);
  });

  it("hands out a token for the right code and accepts it back", () => {
    const gate = new EditGate("pine");
    const result = gate.unlock("pine");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.token).not.toContain("pine");
    expect(gate.allows(result.token)).toBe(true);
    expect(gate.allows("ab")).toBe(false);
  });

  it("signs browsers out when the code changes", () => {
    const first = new EditGate("pine").unlock("pine");
    if (!first.ok) throw new Error("unlock failed");
    expect(new EditGate("cedar").allows(first.token)).toBe(false);
  });

  it("locks for a minute after five wrong codes", () => {
    let now = 0;
    const gate = new EditGate("pine", () => now);
    for (let i = 0; i < 4; i++) expect(gate.unlock("oak")).toEqual({ ok: false, reason: "wrong" });
    expect(gate.unlock("oak")).toMatchObject({ ok: false, reason: "locked" });
    expect(gate.unlock("pine")).toMatchObject({ ok: false, reason: "locked" });
    now = 61_000;
    expect(gate.unlock("pine").ok).toBe(true);
  });

  it("locks only the device that guessed, so the owner can still unlock", () => {
    const gate = new EditGate("long enough code", () => 0);
    for (let i = 0; i < 5; i++) gate.unlock("guess", "10.0.0.66");
    expect(gate.unlock("long enough code", "10.0.0.66")).toMatchObject({ ok: false, reason: "locked" });
    expect(gate.unlock("long enough code", "10.0.0.5").ok).toBe(true);
  });

  it("doubles the lock each time a device runs out of tries, up to an hour", () => {
    let now = 0;
    const gate = new EditGate("long enough code", () => now);
    const lockOut = () => {
      let last: ReturnType<EditGate["unlock"]> = { ok: false, reason: "wrong" };
      for (let i = 0; i < 5; i++) last = gate.unlock("guess", "a");
      return last.ok ? 0 : last.retryAfter;
    };
    const waits: Array<number | undefined> = [];
    for (let round = 0; round < 8; round++) {
      const wait = lockOut();
      waits.push(wait);
      now += (wait ?? 0) * 1000;
    }
    expect(waits).toEqual([60, 120, 240, 480, 960, 1920, 3600, 3600]);
  });

  it("forgets a device that stopped guessing, and one that got the code right", () => {
    let now = 0;
    const gate = new EditGate("long enough code", () => now);
    for (let i = 0; i < 5; i++) gate.unlock("guess", "a");
    now += 60_000;
    for (let i = 0; i < 5; i++) gate.unlock("guess", "a");
    // Two hours of quiet after the lock ends: the next lock is back to a minute.
    now += 120_000 + 2 * 3_600_000 + 1;
    let last = gate.unlock("guess", "a");
    for (let i = 0; i < 4; i++) last = gate.unlock("guess", "a");
    expect(last).toMatchObject({ reason: "locked", retryAfter: 60 });

    now += 60_000;
    expect(gate.unlock("long enough code", "a").ok).toBe(true);
    for (let i = 0; i < 4; i++) expect(gate.unlock("guess", "a")).toEqual({ ok: false, reason: "wrong" });
  });

  it("calls a code shorter than 8 characters weak", () => {
    expect(new EditGate("pine").weak).toBe(true);
    expect(new EditGate("  pine-cone  ").weak).toBe(false);
    expect(new EditGate(undefined).weak).toBe(false);
  });
});

describe("extractPreview", () => {
  it("keeps the part of the title before a separator and finds the icon", () => {
    const html = `<html><head><title>Monarch Money | Personal Finance &amp; Budgeting</title>
      <link rel="icon" href="/static/icon.png"></head><body></body></html>`;
    expect(extractPreview(html, "https://app.monarchmoney.com/dashboard")).toEqual({
      name: "Monarch Money",
      icon: "https://app.monarchmoney.com/static/icon.png",
    });
  });

  it("falls back to the host and its favicon", () => {
    expect(extractPreview("<html></html>", "https://www.iptorrents.com/t")).toEqual({
      name: "Iptorrents",
      icon: "https://www.iptorrents.com/favicon.ico",
    });
  });
});
