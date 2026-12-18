import { describe, expect, it } from "vitest";
import { linkTarget, monitorsOf, pickDisplay } from "./display.ts";

const main = { id: 1, label: "DELL U2720Q", primary: true };
const spare = { id: 2, label: "LG 24MK", primary: false };

describe("pickDisplay", () => {
  it("opens on the spare monitor the first time", () => {
    expect(pickDisplay([main, spare], undefined)).toBe(spare);
    expect(pickDisplay([main], undefined)).toBe(main);
  });

  it("keeps the monitor you chose, by id and then by name", () => {
    expect(pickDisplay([main, spare], { id: 1, label: main.label })).toBe(main);
    expect(pickDisplay([main, { ...spare, id: 9 }], { id: 2, label: spare.label })?.id).toBe(9);
  });

  it("falls back when the chosen monitor is unplugged", () => {
    expect(pickDisplay([main], { id: 2, label: spare.label })).toBe(main);
    expect(pickDisplay([], undefined)).toBeUndefined();
  });
});

describe("linkTarget", () => {
  const wall = "http://127.0.0.1:3000/";
  it("sends bookmarks and homelab links to the browser and keeps the wall's own pages", () => {
    expect(linkTarget("https://github.com", wall)).toBe("browser");
    expect(linkTarget("http://192.168.1.5:8989/", wall)).toBe("browser");
    expect(linkTarget("http://127.0.0.1:8080/", wall)).toBe("browser");
    expect(linkTarget("mailto:me@example.com", wall)).toBe("browser");
    expect(linkTarget("http://127.0.0.1:3000/?page=2", wall)).toBe("wall");
  });

  it("goes nowhere for scripts, files and nonsense", () => {
    expect(linkTarget("javascript:alert(1)", wall)).toBe("nowhere");
    expect(linkTarget("file:///C:/Windows/notepad.exe", wall)).toBe("nowhere");
    expect(linkTarget("not a url", wall)).toBe("nowhere");
  });
});

describe("monitorsOf", () => {
  it("numbers monitors in Windows' order and names the nameless by number", () => {
    const bounds = { x: 0, y: 0, width: 1920, height: 1080 };
    const monitors = monitorsOf([{ ...main, bounds }, { ...spare, label: "", bounds: { ...bounds, x: 1920 } }], 2);
    expect(monitors.map(({ number, label, current }) => ({ number, label, current }))).toEqual([
      { number: 1, label: "DELL U2720Q", current: false },
      { number: 2, label: "Monitor 2", current: true },
    ]);
  });
});
