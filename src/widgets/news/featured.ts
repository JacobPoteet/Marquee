import type { WidgetOf } from "../schemas.ts";
import type { NewsData, Story } from "./schema.ts";

// Two or more feeds that run the same story within this long make it
// breaking news. None of the feeds publish a breaking flag, so agreement
// between sources stands in for one.
export const BREAKING_MS = 15 * 60_000;

export type Featured = { index: number; story: Story; kind: "top" | "breaking"; until: number };

// The story that takes the top slot now, if any: a new story from a feed
// marked `top`, or else one that several feeds carry. The tile grows while
// there is one, so the server and the screen use this same rule.
export function featured(widget: WidgetOf<"news">, data: NewsData, now: number): Featured | null {
  const topMs = widget.top_minutes * 60_000;
  if (topMs <= 0) return null;
  for (const index of data.topCandidates) {
    const story = data.stories[index];
    const until = story ? Date.parse(story.published) + topMs : 0;
    if (story && now < until) return { index, story, kind: "top", until };
  }
  const index = data.stories.findIndex((s) => s.also.length > 0 && now < Date.parse(s.published) + BREAKING_MS);
  const story = data.stories[index];
  return story ? { index, story, kind: "breaking", until: Date.parse(story.published) + BREAKING_MS } : null;
}
