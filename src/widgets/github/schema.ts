import { z } from "zod";
import { placement } from "../placement.ts";

// Your GitHub account: the contribution streak, what merged this week, and
// any open pull request or broken build across your repositories. `token` is
// a personal access token, kept in .env. Read access is enough for everything
// but merging a pull request from the tile, which writes to Contents.
export const githubSchema = z.object({
  type: z.literal("github"),
  ...placement("large"),
  title: z.string().default("GitHub"),
  token: z.string().min(1),
  // Repositories to leave out, by name, such as ones whose names should not
  // be on a wall. Their contributions still count towards the streak.
  hide: z.array(z.string().min(1)).default([]),
  // Open pull requests and broken builds nobody has touched for this many days
  // are counted as old rather than listed, so an abandoned one never crowds
  // out the rest.
  stale_days: z.number().min(1).default(14),
  // The GraphQL endpoint, for GitHub Enterprise.
  api: z.url().default("https://api.github.com/graphql"),
  // Seconds between checks.
  every: z.number().min(30).default(120),
});

// failed: a check failed. blocked: conflicts, or a reviewer asked for changes.
// running: checks have not finished. ready: nothing stands in its way.
export type PullState = "failed" | "blocked" | "running" | "draft" | "ready";

export type Pull = { repo: string; title: string; url: string; state: PullState; updated: string };

export type GithubData = {
  // The account's own page.
  url: string;
  // Days in a row with a contribution. A day with none yet does not end it.
  streak: number;
  // The longest streak in the last year.
  best: number;
  today: number;
  year: number;
  // Contributions per day, oldest first, from a Sunday up to today.
  days: number[];
  // The last of those days, YYYY-MM-DD.
  until: string;
  // Pull requests merged in the last seven days, busiest repository first.
  // Repositories past the first few are added up in `others`.
  merged: { total: number; repos: Array<{ name: string; count: number }>; others: number };
  pulls: Pull[];
  // Open pull requests past `stale_days`, left out of `pulls`.
  older: number;
  // Repositories whose default branch fails its checks, and the last commit.
  broken: Array<{ repo: string; url: string; at: string }>;
  release: { repo: string; tag: string; at: string } | null;
};
