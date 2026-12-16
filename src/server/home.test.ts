import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { desktopEnv, pickConfig, resolveHome, seedHome } from "./home.ts";

const repo = resolve(import.meta.dirname, "../..");

function scratch(): string {
  return mkdtempSync(join(tmpdir(), "marquee-home-"));
}

describe("home", () => {
  it("is the working folder unless MARQUEE_HOME names another", () => {
    expect(resolveHome({}, "/srv/marquee")).toBe(resolve("/srv/marquee"));
    expect(resolveHome({ MARQUEE_HOME: "/data" }, "/srv/marquee")).toBe(resolve("/data"));
  });

  it("reads your own dashboard, then the example", () => {
    const home = scratch();
    expect(pickConfig(home, repo, {})).toEqual({ path: join(repo, "config.example", "dashboard.yaml"), example: true });
    mkdirSync(join(home, "config"));
    writeFileSync(join(home, "config", "dashboard.yaml"), "pages: []\n");
    expect(pickConfig(home, repo, {})).toEqual({ path: join(home, "config", "dashboard.yaml"), example: false });
    expect(pickConfig(home, repo, { MARQUEE_CONFIG: "other.yaml" }).path).toBe(join(home, "other.yaml"));
  });

  it("seeds an empty home once and never overwrites your files", () => {
    const home = scratch();
    const made = seedHome(home, repo);
    expect(made).toEqual([join(home, "config", "dashboard.yaml"), join(home, ".env")]);
    expect(readFileSync(made[0]!, "utf8")).toBe(readFileSync(join(repo, "config.example", "dashboard.yaml"), "utf8"));
    writeFileSync(made[0]!, "pages: []\n");
    expect(seedHome(home, repo)).toEqual([]);
    expect(readFileSync(made[0]!, "utf8")).toBe("pages: []\n");
  });

  it("comments out the server's PORT and HOST in a desktop .env", () => {
    const env = desktopEnv("# top\nPORT=3000\nHOST=0.0.0.0\nKEY=1\n");
    expect(env).toContain("# PORT=3000\n# HOST=0.0.0.0\nKEY=1");
    expect(env).not.toMatch(/^HOST=/m);
    expect(env.indexOf("127.0.0.1")).toBeLessThan(env.indexOf("# PORT=3000"));
  });
});
