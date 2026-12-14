import { describe, expect, it } from "vitest";
import { EditGate } from "./edit-gate.ts";
import { extractPreview } from "./preview.ts";

describe("EditGate", () => {
  it("is off without a code", () => {
    const gate = new EditGate(undefined);
    expect(gate.enabled).toBe(false);
    expect(gate.unlock("anything")).toEqual({ ok: false, reason: "off" });
    expect(gate.allows("00")).toBe(false);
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
