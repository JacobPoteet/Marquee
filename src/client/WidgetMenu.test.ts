import { describe, expect, it } from "vitest";
import type { Widget, WidgetStates } from "../shared/schema.ts";
import { buildLine, statusOf, updateLine } from "./WidgetMenu.tsx";

describe("buildLine", () => {
  it("names the version, the build's short hash and when it was built", () => {
    const line = buildLine({ version: "0.2.1", build: "1a2b3c4d5e6f", built: "2026-12-17T19:15:00Z" }, "en-US");
    expect(line).toMatch(/^Marquee 0\.2\.1, build 1a2b3c4d, Dec 17, \d{1,2}:15 [AP]M$/);
  });

  it("says dev build where there is no built client", () => {
    expect(buildLine({ version: "0.2.1", build: null, built: null })).toBe("Marquee 0.2.1, dev build");
  });
});

describe("updateLine", () => {
  it("shows a download, a ready update and a restart whether or not you pressed", () => {
    expect(updateLine({ kind: "downloading", version: "0.5.0", percent: 42 }, false)).toBe("Downloading 0.5.0, 42%");
    expect(updateLine({ kind: "ready", version: "0.5.0" }, false)).toBe("0.5.0 is ready: press to restart");
    expect(updateLine({ kind: "installing", version: "0.5.0" }, true)).toBe("Restarting into 0.5.0");
  });

  it("answers a press with the check's outcome, and stays quiet otherwise", () => {
    expect(updateLine({ kind: "current", at: "2026-12-17T22:00:00Z" }, true)).toBe("Up to date");
    expect(updateLine({ kind: "current", at: "2026-12-17T22:00:00Z" }, false)).toBeNull();
    expect(updateLine({ kind: "checking" }, false)).toBeNull();
    expect(updateLine({ kind: "error", message: "net::ERR_INTERNET_DISCONNECTED\nat ..." }, true)).toBe("No update: net::ERR_INTERNET_DISCONNECTED");
    expect(updateLine({ kind: "off", reason: "Updates run in the installed app" }, true)).toBeNull();
  });
});

describe("statusOf", () => {
  const widgets = [{ type: "stocks", show: "always" }, { type: "pihole", show: "standby", rotate: true }, { type: "github", show: "standby", rotate: false }] as Widget[];
  const line = (index: number, state: object, hidden: number[] = []) => statusOf(widgets[index]!, index, widgets, { [`0.${index}`]: { status: "ok", every: 1, ...state } } as WidgetStates, new Set(hidden));

  it("says why a standby tile is up, and whose place it has", () => {
    expect(line(1, { turn: "turn" })).toBe("On the wall for its turn");
    expect(line(1, { turn: "new", takes: "0.0" })).toBe("On the wall with something new, in Markets's place");
    expect(line(1, { level: "active" })).toBe("On the wall");
  });

  it("says where a waiting one is in line, or why it is not", () => {
    expect(line(1, { next: 1 }, [1])).toBe("Up next");
    expect(line(1, { next: 3 }, [1])).toBe("2 ahead of it in line");
    expect(line(1, {}, [1])).toBe("Nothing to show now");
    expect(line(2, {}, [2])).toBe("Waiting for something new");
    expect(line(1, { status: "error" }, [1])).toBe("Not answering");
  });
});
