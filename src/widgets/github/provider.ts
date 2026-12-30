import type { Provider } from "../provider.ts";
import type { WidgetOf } from "../schemas.ts";
import type { GithubData, Pull, PullState } from "./schema.ts";

type Github = WidgetOf<"github">;

const DAY = 86_400_000;
// The map shows this many weeks, the current one included.
const WEEKS = 17;
const TOP_REPOS = 3;
// In a widget's memory: the last commit of each pull request, by its address.
const HEADS = "heads";

const PULL = `title url headRefOid isDraft updatedAt mergeable reviewDecision repository { name }
  commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }`;

// Two small queries rather than one: GitHub answers 502 when a single query
// takes it too long, and checks on many repositories are the slow part.
export const ACCOUNT = `query($merged: String!) {
  viewer {
    url
    contributionsCollection { contributionCalendar { totalContributions weeks { contributionDays { date contributionCount } } } }
    pullRequests(states: OPEN, first: 20, orderBy: { field: UPDATED_AT, direction: DESC }) { nodes { ${PULL} } }
  }
  search(query: $merged, type: ISSUE, first: 100) { issueCount nodes { ... on PullRequest { repository { name } } } }
}`;

export const REPOS = `query {
  viewer {
    repositories(first: 40, ownerAffiliations: OWNER, isFork: false, isArchived: false, orderBy: { field: PUSHED_AT, direction: DESC }) {
      nodes {
        name url
        latestRelease { tagName publishedAt }
        defaultBranchRef { target { ... on Commit { committedDate statusCheckRollup { state } } } }
        pullRequests(states: OPEN, first: 10, orderBy: { field: UPDATED_AT, direction: DESC }) { nodes { ${PULL} } }
      }
    }
  }
}`;

// One pull request as it stands, asked just before merging it.
export const ONE = `query($owner: String!, $name: String!, $number: Int!) {
  viewer { login }
  repository(owner: $owner, name: $name) { pullRequest(number: $number) { ${PULL} } }
}`;

type Rollup = { state: string } | null;
type PullNode = {
  title: string;
  url: string;
  headRefOid: string;
  isDraft: boolean;
  updatedAt: string;
  mergeable: string;
  reviewDecision: string | null;
  repository: { name: string };
  commits: { nodes: Array<{ commit: { statusCheckRollup: Rollup } } | null> };
};
type Nodes<T> = { nodes: Array<T | null> };
type CalendarDay = { date: string; contributionCount: number };

export type Account = {
  viewer: {
    url: string;
    contributionsCollection: { contributionCalendar: { totalContributions: number; weeks: Array<{ contributionDays: CalendarDay[] }> } };
    pullRequests: Nodes<PullNode>;
  };
  search: { issueCount: number } & Nodes<{ repository?: { name: string } }>;
};

export type Repos = {
  viewer: {
    repositories: Nodes<{
      name: string;
      url: string;
      latestRelease: { tagName: string; publishedAt: string | null } | null;
      defaultBranchRef: { target: { committedDate?: string; statusCheckRollup?: Rollup } | null } | null;
      pullRequests: Nodes<PullNode>;
    }>;
  };
};

// Something left red or open for days is no longer news, so it stays listed
// but stops holding the tile at its busy size.
const recent = (at: string, now: number) => now - Date.parse(at) < DAY;

export const githubProvider: Provider<Github> = {
  every: (widget) => widget.every * 1000,
  secret: ["token"],
  keys: [
    {
      path: "token",
      env: "GITHUB_TOKEN",
      label: "GitHub token",
      from: "Make a fine-grained token for all your repositories, with read access to Contents, Pull requests, Commit statuses and Actions. To merge from the wall, give Contents write access too.",
      link: "https://github.com/settings/personal-access-tokens/new",
    },
  ],
  activity: {
    level: (widget, data, now) => {
      const { pulls, broken } = data;
      if (broken.some((b) => recent(b.at, now)) || pulls.some((p) => p.state === "failed" && recent(p.updated, now))) return "alert";
      return widget.show !== "standby" && pulls.some((p) => recent(p.updated, now)) ? "active" : "quiet";
    },
    settle: 60_000,
  },
  // On standby, a pull request that opens or turns ready is news, and so is a
  // release. A broken build stays an alert.
  news: (_widget, data, now) => {
    const { pulls, release } = data;
    return [
      ...pulls.filter((p) => recent(p.updated, now)).flatMap((p) => [{ key: p.url }, ...(p.state === "ready" ? [{ key: `${p.url} ready` }] : [])]),
      ...(release && recent(release.at, now) ? [{ key: `${release.repo} ${release.tag}` }] : []),
    ];
  },
  // Squashes and merges a pull request the tile called ready. The tile may be
  // minutes old, so this asks again first, and merges only the commit it saw.
  async act(widget, url, data, signal, memory) {
    if (!data.pulls.some((pull) => pull.url === url && pull.state === "ready")) throw new Error("No longer ready to merge");
    const [owner, name, , number] = new URL(url).pathname.split("/").slice(1) as [string, string, string, string];
    const { repository } = await ask<{ repository: { pullRequest: PullNode | null } | null }>(widget, ONE, signal, { owner, name, number: Number(number) });
    const pull = repository?.pullRequest;
    if (!pull || stateOf(pull) !== "ready") throw new Error("No longer ready to merge");
    if (pull.headRefOid !== (memory.get(HEADS) as Map<string, string> | undefined)?.get(url)) throw new Error("New commits came in, so look again first");
    await merge(widget, `repos/${owner}/${name}/pulls/${number}/merge`, pull.headRefOid, signal);
  },
  async fetch(widget, signal, memory): Promise<GithubData> {
    const now = new Date();
    const since = new Date(now.getTime() - 7 * DAY).toISOString().slice(0, 19);
    const [account, repos] = await Promise.all([
      ask<Account>(widget, ACCOUNT, signal, { merged: `is:pr is:merged author:@me merged:>=${since}Z` }),
      ask<Repos>(widget, REPOS, signal),
    ]);
    memory.set(HEADS, new Map(nodesOf(account, present(repos.viewer.repositories)).map((node) => [node.url, node.headRefOid])));
    return summarise(account, repos, widget, now);
  },
};

export function summarise(account: Account, repos: Repos, { hide, stale_days }: Pick<Github, "hide" | "stale_days">, now: Date): GithubData {
  const fresh = (at: string) => now.getTime() - Date.parse(at) < stale_days * DAY;
  const hidden = new Set(hide.map((name) => name.toLowerCase()));
  const shown = (name: string) => !hidden.has(name.toLowerCase());
  const own = present(repos.viewer.repositories).filter((repo) => shown(repo.name));

  const pulls = new Map<string, Pull>();
  for (const node of nodesOf(account, own)) {
    if (!shown(node.repository.name)) continue;
    pulls.set(node.url, { repo: node.repository.name, title: node.title, url: node.url, state: stateOf(node), updated: node.updatedAt });
  }

  const open = [...pulls.values()];
  const listed = open.filter((pull) => fresh(pull.updated));

  const merges = present(account.search).flatMap((node) => (node.repository ? [node.repository.name] : []));
  const counts = new Map<string, number>();
  for (const name of merges.filter(shown)) counts.set(name, (counts.get(name) ?? 0) + 1);
  const ranked = [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  // Search lists 100 at most but counts them all.
  const total = account.search.issueCount - merges.filter((name) => !shown(name)).length;
  const top = ranked.slice(0, TOP_REPOS);

  const releases = own
    .flatMap((repo) => (repo.latestRelease?.publishedAt ? [{ repo: repo.name, tag: repo.latestRelease.tagName, at: repo.latestRelease.publishedAt }] : []))
    .sort((a, b) => b.at.localeCompare(a.at));

  const calendar = account.viewer.contributionsCollection.contributionCalendar;
  return {
    url: account.viewer.url,
    ...streaks(calendar.weeks.flatMap((week) => week.contributionDays), localDay(now)),
    year: calendar.totalContributions,
    merged: { total, repos: top, others: total - top.reduce((n, repo) => n + repo.count, 0) },
    pulls: listed.sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || b.updated.localeCompare(a.updated)),
    older: open.length - listed.length,
    broken: own.flatMap((repo) => {
      const commit = repo.defaultBranchRef?.target;
      const at = commit?.committedDate;
      return at && fresh(at) && failed(commit.statusCheckRollup) ? [{ repo: repo.name, url: `${repo.url}/actions`, at }] : [];
    }),
    release: releases[0] ?? null,
  };
}

// Your own pull requests anywhere, and anyone's on your repositories. One can
// be in both.
const nodesOf = (account: Account, own: Array<Repos["viewer"]["repositories"]["nodes"][number] & object>): PullNode[] => [...present(account.viewer.pullRequests), ...own.flatMap((repo) => present(repo.pullRequests))];

// The streak up to `today` (YYYY-MM-DD), the longest one, and the days the
// map draws. GitHub's calendar may run a day ahead of or behind this clock:
// an empty tomorrow is dropped, and a missing today counts as empty.
export function streaks(calendar: CalendarDay[], today: string): Pick<GithubData, "streak" | "best" | "today" | "days" | "until"> {
  const days = [...calendar];
  while (days.length > 0 && days.at(-1)!.date > today && days.at(-1)!.contributionCount === 0) days.pop();
  if (days.length > 0 && days.at(-1)!.date < today) days.push({ date: today, contributionCount: 0 });

  let best = 0;
  let run = 0;
  let before = 0;
  for (const day of days) {
    before = run;
    run = day.contributionCount > 0 ? run + 1 : 0;
    best = Math.max(best, run);
  }

  // Weeks start on Sunday, as GitHub draws them.
  const last = days.at(-1);
  const weekday = last ? new Date(`${last.date}T00:00:00Z`).getUTCDay() : 0;
  return {
    streak: run || before,
    best,
    today: last?.contributionCount ?? 0,
    until: last?.date ?? today,
    days: days.slice(-((WEEKS - 1) * 7 + weekday + 1)).map((day) => day.contributionCount),
  };
}

const ORDER: readonly PullState[] = ["failed", "blocked", "ready", "running", "draft"];

const failed = (rollup: Rollup | undefined) => rollup?.state === "FAILURE" || rollup?.state === "ERROR";

function stateOf(node: PullNode): PullState {
  const rollup = node.commits.nodes[0]?.commit.statusCheckRollup;
  if (failed(rollup)) return "failed";
  if (node.mergeable === "CONFLICTING" || node.reviewDecision === "CHANGES_REQUESTED") return "blocked";
  if (node.isDraft) return "draft";
  return rollup?.state === "PENDING" || rollup?.state === "EXPECTED" ? "running" : "ready";
}

const present = <T>(list: Nodes<T>): T[] => list.nodes.filter((node): node is NonNullable<typeof node> => node !== null) as T[];

// The date on this machine's clock, YYYY-MM-DD.
function localDay(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// The REST API beside the GraphQL one: api.github.com for api.github.com/graphql,
// and /api/v3 for GitHub Enterprise's /api/graphql.
export const restOf = (api: string) => api.replace(/\/api\/graphql\/?$/, "/api/v3").replace(/\/graphql\/?$/, "");

async function merge(widget: Github, path: string, sha: string, signal: AbortSignal): Promise<void> {
  const response = await send(widget, `${restOf(widget.api)}/${path}`, "PUT", { merge_method: "squash", sha }, signal);
  if (response.ok) return;
  // What GitHub says of a token that may only read, or of a repository that
  // is not yours to merge into.
  if (response.status === 403 || response.status === 404) throw new Error("The token needs write access to Contents to merge");
  const body = (await response.json().catch(() => null)) as { message?: string } | null;
  throw new Error(body?.message ?? `GitHub answered ${response.status}`);
}

// One call to GitHub, once it is past what every call can fail on.
async function send(widget: Github, url: string, method: "POST" | "PUT", body: unknown, signal: AbortSignal): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      signal,
      headers: { authorization: `Bearer ${widget.token}`, "content-type": "application/json", "user-agent": "marquee" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(signal.aborted ? "No answer in time" : "Can't reach GitHub");
  }
  if (response.status === 401) throw new Error("Token refused: it may have expired");
  if (response.status === 429 || (response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0")) throw new Error("GitHub's rate limit is used up for now");
  return response;
}

async function ask<T>(widget: Github, query: string, signal: AbortSignal, variables: Record<string, string | number> = {}): Promise<T> {
  const response = await send(widget, widget.api, "POST", { query, variables }, signal);
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  const body = (await response.json().catch(() => null)) as { data?: T & { viewer?: unknown }; errors?: Array<{ message: string }> } | null;
  // A token that may not read one field still gets the rest, with that field
  // null and an error beside it.
  if (!body?.data?.viewer) throw new Error(body?.errors?.[0]?.message ?? "GitHub gave no data");
  return body.data;
}
