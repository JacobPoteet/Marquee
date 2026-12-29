import { describe, expect, it } from "vitest";
import { Boundary } from "./Boundary.tsx";

describe("Boundary", () => {
  it("shows the fallback after a failure, and tries again only once what it draws has changed", () => {
    const data = { n: 1 };
    const failed = { failed: false, of: data, ...Boundary.getDerivedStateFromError() };
    const boundary = (state: typeof failed) => Object.assign(new Boundary({ children: "tile", fallback: "sorry", of: data }), { state }).render();
    expect(boundary(failed)).toBe("sorry");
    expect(Boundary.getDerivedStateFromProps({ children: null, fallback: null, of: data }, failed)).toBeNull();
    const next = Boundary.getDerivedStateFromProps({ children: null, fallback: null, of: { n: 1 } }, failed)!;
    expect(boundary(next as typeof failed)).toBe("tile");
  });
});
