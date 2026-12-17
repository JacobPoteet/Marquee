import { describe, expect, it } from "vitest";
import { buildLine, updateLine } from "./WidgetMenu.tsx";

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
