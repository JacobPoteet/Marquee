import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseConfig } from "../../server/config.ts";
import { exampleWithWidget } from "../example.ts";
import type { WidgetOf } from "../schemas.ts";
import { githubProvider, restOf, streaks, summarise, type Account, type Repos } from "./provider.ts";
import type { GithubData } from "./schema.ts";

const NOW = new Date(2026, 11, 18, 12);
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();

type Pull = Account["viewer"]["pullRequests"]["nodes"][number] & object;
const pull = (repo: string, number: number, fields: Partial<Pull> = {}, checks: string | null = "SUCCESS"): Pull => ({
  title: `Change ${number}`,
  url: `https://github.com/me/${repo}/pull/${number}`,
  headRefOid: `head-${number}`,
  isDraft: false,
  updatedAt: ago(0.1),
  mergeable: "MERGEABLE",
  reviewDecision: null,
  repository: { name: repo },
  commits: { nodes: [{ commit: { statusCheckRollup: checks ? { state: checks } : null } }] },
  ...fields,
});

const account = (pulls: Pull[] = [], merged: string[] = [], total = merged.length): Account => ({
  viewer: {
    url: "https://github.com/me",
    contributionsCollection: { contributionCalendar: { totalContributions: 9, weeks: [{ contributionDays: [{ date: "2026-12-17", contributionCount: 9 }, { date: "2026-12-18", contributionCount: 0 }] }] } },
    pullRequests: { nodes: pulls },
  },
  search: { issueCount: total, nodes: merged.map((name) => ({ repository: { name } })) },
});

type Repo = Repos["viewer"]["repositories"]["nodes"][number] & object;
const repo = (name: string, fields: Partial<Repo> = {}, checks: string | null = "SUCCESS", committed = ago(0.1)): Repo => ({
  name,
  url: `https://github.com/me/${name}`,
  latestRelease: null,
  defaultBranchRef: { target: { committedDate: committed, statusCheckRollup: checks ? { state: checks } : null } },
  pullRequests: { nodes: [] },
  ...fields,
});
const repos = (...nodes: Repo[]): Repos => ({ viewer: { repositories: { nodes } } });
const sum = (a: Account, r: Repos, options: { hide?: string[]; stale_days?: number } = {}) => summarise(a, r, { hide: [], stale_days: 14, ...options }, NOW);

describe("streaks", () => {
  // Days ending on `last`, a Friday by default.
  const calendar = (counts: number[], last = "2026-12-18") =>
    counts.map((contributionCount, i) => ({ date: new Date(Date.parse(`${last}T00:00:00Z`) - (counts.length - 1 - i) * 86_400_000).toISOString().slice(0, 10), contributionCount }));
  const today = "2026-12-18";

  it("keeps the streak while today is still empty, and counts today once it is not", () => {
    expect(streaks(calendar([1, 1, 1, 0, 2, 3, 0]), today)).toMatchObject({ streak: 2, best: 3, today: 0 });
    expect(streaks(calendar([1, 1, 1, 0, 2, 3, 4]), today)).toMatchObject({ streak: 3, best: 3, today: 4 });
  });

  it("ends the streak after a whole empty day", () => {
    expect(streaks(calendar([5, 5, 0, 0]), today).streak).toBe(0);
  });

  it("drops an empty tomorrow when GitHub's day is ahead of this clock", () => {
    expect(streaks(calendar([1, 4, 0], "2026-12-19"), today)).toMatchObject({ streak: 2, today: 4, until: today });
  });

  it("treats a missing today as empty when GitHub's day is behind", () => {
    expect(streaks(calendar([1, 4], "2026-12-17"), today)).toMatchObject({ streak: 2, today: 0 });
    expect(streaks(calendar([1, 0], "2026-12-17"), today).streak).toBe(0);
  });

  it("starts the map on a Sunday, and copes with a new account", () => {
    expect(streaks(calendar(new Array(370).fill(1)), today).days).toHaveLength(16 * 7 + 6);
    expect(streaks([], today)).toEqual({ streak: 0, best: 0, today: 0, until: today, days: [] });
  });
});

describe("summarise", () => {
  it("lists your pull requests and anyone's on your repositories once, worst first", () => {
    const mine = pull("app", 1);
    const data = sum(
      account([mine, pull("elsewhere", 2, {}, "FAILURE")]),
      repos(repo("app", { pullRequests: { nodes: [mine, pull("app", 3, { isDraft: true }), pull("app", 4, { mergeable: "CONFLICTING" }), pull("app", 5, {}, "PENDING"), pull("app", 6, {}, null)] } })),
    );
    expect(data.pulls.map((p) => [p.url.split("/").at(-1), p.state])).toEqual([
      ["2", "failed"],
      ["4", "blocked"],
      ["1", "ready"],
      ["6", "ready"],
      ["5", "running"],
      ["3", "draft"],
    ]);
  });

  it("counts abandoned pull requests rather than listing them, and drops old broken builds", () => {
    const data = sum(account([pull("app", 1, { updatedAt: ago(200) }), pull("app", 2)]), repos(repo("app", {}, "FAILURE"), repo("attic", {}, "FAILURE", ago(160))));
    expect(data.pulls).toHaveLength(1);
    expect(data.older).toBe(1);
    expect(data.broken).toEqual([{ repo: "app", url: "https://github.com/me/app/actions", at: ago(0.1) }]);
  });

  it("ranks the week's repositories and adds up the rest, past what search lists", () => {
    const { merged } = sum(account([], ["a", "b", "b", "c", "d", "e"], 130), repos());
    expect(merged).toEqual({ total: 130, repos: [{ name: "b", count: 2 }, { name: "a", count: 1 }, { name: "c", count: 1 }], others: 126 });
  });

  it("never names a hidden repository", () => {
    const release = { tagName: "v1", publishedAt: ago(1) };
    const data = sum(account([pull("Secret", 1)], ["Secret", "app"]), repos(repo("Secret", { latestRelease: release }, "FAILURE"), repo("app")), { hide: ["secret"] });
    expect(JSON.stringify(data)).not.toContain("Secret");
    expect(data.merged.total).toBe(1);
  });

  it("copes with an empty repository and fields the token may not read", () => {
    const data = sum(account(), { viewer: { repositories: { nodes: [null, repo("empty", { defaultBranchRef: null }), repo("bare", {}, null)] } } });
    expect(data).toMatchObject({ broken: [], pulls: [], release: null });
  });
});

describe("github news", () => {
  const news = (fields: Partial<GithubData>) => githubProvider.news!({} as never, { pulls: [], broken: [], release: null, ...fields } as GithubData, NOW.getTime())!.map((item) => item.key);
  const pull = (state: "running" | "ready", updated: string) => ({ repo: "a", title: "t", url: "u", state, updated });

  it("tells a pull request opening, then turning ready, and a release, for a day", () => {
    expect(news({ pulls: [pull("running", ago(0.1))] })).toEqual(["u"]);
    expect(news({ pulls: [pull("ready", ago(0.1))] })).toEqual(["u", "u ready"]);
    expect(news({ pulls: [pull("ready", ago(2))], release: { repo: "a", tag: "v1", at: ago(0.2) } })).toEqual(["a v1"]);
  });

  it("keeps a standby tile out of the busy line until something fails", () => {
    const level = (state: "ready" | "failed") => githubProvider.activity!.level({ show: "standby" } as never, { pulls: [{ ...pull("ready", ago(0.1)), state }], broken: [] } as unknown as GithubData, NOW.getTime());
    expect(level("ready")).toBe("quiet");
    expect(level("failed")).toBe("alert");
  });
});

describe("github activity", () => {
  const level = (fields: Partial<GithubData>) => githubProvider.activity!.level({} as never, { pulls: [], broken: [], ...fields } as GithubData, NOW.getTime());
  const open = (state: "failed" | "ready", updated: string) => ({ repo: "a", title: "t", url: "u", state, updated });

  it("is active for an open pull request and alerts on a failure, for a day", () => {
    expect(level({})).toBe("quiet");
    expect(level({ pulls: [open("ready", ago(0.1))] })).toBe("active");
    expect(level({ pulls: [open("failed", ago(0.1))] })).toBe("alert");
    expect(level({ broken: [{ repo: "a", url: "u", at: ago(0.5) }] })).toBe("alert");
    expect(level({ pulls: [open("failed", ago(2))], broken: [{ repo: "a", url: "u", at: ago(2) }] })).toBe("quiet");
  });
});

describe("merging from the tile", () => {
  let server: Server;
  let base = "";
  // What the fake GitHub says of the pull request now, and to the merge.
  let now: Pull | null = null;
  let answer: [number, unknown] = [200, { merged: true }];
  let merges: Array<{ method: string | undefined; url: string | undefined; auth: string | undefined; body: unknown }> = [];

  beforeAll(async () => {
    server = createServer(async (request, response) => {
      let text = "";
      for await (const chunk of request) text += chunk;
      const body = JSON.parse(text) as { query?: string };
      const json = (status: number, value: unknown) => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
      if (request.url !== "/graphql") {
        merges.push({ method: request.method, url: request.url, auth: request.headers.authorization, body });
        return json(...answer);
      }
      if (body.query!.includes("pullRequest(number")) return json(200, { data: { viewer: { login: "me" }, repository: { pullRequest: now } } });
      json(200, { data: body.query!.includes("repositories(") ? repos(repo("app")) : account([pull("app", 7, { updatedAt: new Date().toISOString() }), pull("app", 8, { isDraft: true, updatedAt: new Date().toISOString() })]) });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });
  afterAll(() => {
    server.close();
  });

  // A press on a pull request after the tile's first check.
  async function press(number: number) {
    const result = parseConfig(`pages: [{ name: Home, widgets: [{ type: github, token: plain-token, api: "${base}/graphql" }] }]`, {});
    if (!result.ok) throw new Error(result.errors.join("; "));
    const widget = result.config.pages[0]!.widgets[0] as WidgetOf<"github">;
    const memory = new Map<string, unknown>();
    const signal = new AbortController().signal;
    merges = [];
    const data = await githubProvider.fetch(widget, signal, memory);
    await githubProvider.act!(widget, `https://github.com/me/app/pull/${number}`, data, signal, memory);
  }

  it("squashes the commit the tile saw", async () => {
    now = pull("app", 7);
    answer = [200, { merged: true }];
    await press(7);
    expect(merges).toEqual([{ method: "PUT", url: "/repos/me/app/pulls/7/merge", auth: "Bearer plain-token", body: { merge_method: "squash", sha: "head-7" } }]);
  });

  it("merges nothing the tile did not call ready, or that has changed since", async () => {
    now = pull("app", 7);
    await expect(press(8)).rejects.toThrow("No longer ready");
    await expect(press(99)).rejects.toThrow("No longer ready");
    now = pull("app", 7, {}, "PENDING");
    await expect(press(7)).rejects.toThrow("No longer ready");
    now = pull("app", 7, { headRefOid: "newer" });
    await expect(press(7)).rejects.toThrow("New commits");
    expect(merges).toEqual([]);
  });

  it("says why GitHub would not merge", async () => {
    now = pull("app", 7);
    answer = [403, { message: "Resource not accessible by personal access token" }];
    await expect(press(7)).rejects.toThrow("write access to Contents");
    answer = [405, { message: "Squash merges are not allowed on this repository." }];
    await expect(press(7)).rejects.toThrow("Squash merges are not allowed");
  });

  it("finds the REST API beside the GraphQL one", () => {
    expect(restOf("https://api.github.com/graphql")).toBe("https://api.github.com");
    expect(restOf("https://git.example.com/api/graphql")).toBe("https://git.example.com/api/v3");
  });
});

describe("github provider", () => {
  // A fake GitHub. The path picks its behaviour.
  let server: Server;
  let base = "";
  const asked: Array<{ auth: string | undefined; body: { query: string; variables: Record<string, string> } }> = [];

  beforeAll(async () => {
    server = createServer(async (request, response) => {
      let text = "";
      for await (const chunk of request) text += chunk;
      const body = JSON.parse(text) as (typeof asked)[number]["body"];
      asked.push({ auth: request.headers.authorization, body });
      const json = (status: number, value: unknown, headers = {}) => response.writeHead(status, { "content-type": "application/json", ...headers }).end(JSON.stringify(value));
      if (request.url === "/refused") return json(401, { message: "Bad credentials" });
      if (request.url === "/limited") return json(403, {}, { "x-ratelimit-remaining": "0" });
      if (request.url === "/broken") return json(200, { data: null, errors: [{ message: "Something went wrong" }] });
      json(200, { data: body.query.includes("repositories(") ? repos(repo("app")) : account([], ["app"]), errors: [{ message: "Resource not accessible by personal access token" }] });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });
  afterAll(() => {
    server.close();
  });

  function widget(path: string) {
    const result = parseConfig(`pages: [{ name: Home, widgets: [{ type: github, token: plain-token, api: "${base}/${path}" }] }]`, {});
    if (!result.ok) throw new Error(result.errors.join("; "));
    return { widget: result.config.pages[0]!.widgets[0] as WidgetOf<"github">, client: result.clientConfig };
  }
  const run = (path: string) => githubProvider.fetch(widget(path).widget, new AbortController().signal, new Map()) as Promise<GithubData>;

  it("sends the token and keeps what came back beside an error", async () => {
    asked.length = 0;
    expect((await run("ok")).merged.total).toBe(1);
    expect(asked.map((a) => a.auth)).toEqual(["Bearer plain-token", "Bearer plain-token"]);
    expect(asked.map((a) => a.body.variables.merged).find(Boolean)).toMatch(/^is:pr is:merged author:@me merged:>=\d{4}-\d\d-\d\dT[\d:]+Z$/);
  });

  it("says why GitHub gave nothing", async () => {
    await expect(run("refused")).rejects.toThrow("Token refused");
    await expect(run("limited")).rejects.toThrow("rate limit");
    await expect(run("broken")).rejects.toThrow("Something went wrong");
  });

  it("never sends the token to the screen", () => {
    expect(JSON.stringify(widget("ok").client)).not.toContain("plain-token");
  });

  it("parses the commented example in config.example once uncommented", () => {
    const result = parseConfig(exampleWithWidget("github"), { GITHUB_TOKEN: "t" });
    expect(result.ok && result.config.pages[0]!.widgets.some((w) => w.type === "github")).toBe(true);
  });
});
