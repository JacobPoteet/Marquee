import { isMap, isScalar, isSeq, parseDocument, type YAMLSeq } from "yaml";
import { z } from "zod";
import type { EditResult } from "../bookmarks/edit.ts";
import { leagueOf, type Team } from "./schema.ts";

// Edits to a sports widget's teams, applied to the text of dashboard.yaml
// through the yaml library's document model, so comments, key order and
// flow style survive. A team is written league/TEAM, such as nfl/PIT.

const teamText = z
  .string()
  .trim()
  .min(3)
  .max(60)
  .regex(/^[A-Za-z0-9.-]+(\/[A-Za-z0-9.-]+)?\/[A-Za-z0-9.-]+$/, "Write a team as league/TEAM, such as nfl/PIT")
  .transform((text, context) => {
    const at = text.lastIndexOf("/");
    const league = leagueOf(text.slice(0, at));
    if (!league) {
      context.addIssue({ code: "custom", message: `${text.slice(0, at)} is not a league Marquee knows` });
      return z.NEVER;
    }
    return { league: league.key, team: text.slice(at + 1).toUpperCase() };
  });

export const teamEdit = z.object({
  page: z.number().int().min(0),
  widget: z.number().int().min(0),
  op: z.discriminatedUnion("op", [
    z.object({ op: z.literal("add"), symbol: teamText, index: z.number().int().min(0).optional() }),
    z.object({ op: z.literal("remove"), symbol: z.string() }),
    z.object({ op: z.literal("move"), symbol: z.string(), index: z.number().int().min(0) }),
  ]),
});

export type TeamEdit = z.infer<typeof teamEdit>;

export const teamKey = (team: Pick<Team, "league" | "team">) => `${leagueOf(team.league)?.key ?? team.league.toLowerCase()}/${team.team.toUpperCase()}`;

export function applyTeamEdit(text: string, edit: TeamEdit): EditResult {
  const doc = parseDocument(text);
  if (doc.errors.length > 0) return { ok: false, error: "dashboard.yaml has a YAML error; fix it by hand first" };

  const widget = doc.getIn(["pages", edit.page, "widgets", edit.widget], true);
  if (!isMap(widget) || widget.get("type") !== "sports") return { ok: false, error: "That widget is not a sports widget" };
  const teams: unknown = widget.get("teams", true);
  if (!isSeq(teams)) return { ok: false, error: "Edit this widget's teams in dashboard.yaml" };

  const op = edit.op;
  switch (op.op) {
    case "add": {
      const key = teamKey(op.symbol);
      if (indexOf(teams, key) >= 0) return { ok: false, error: `${key} is already tracked` };
      const at = Math.min(op.index ?? teams.items.length, teams.items.length);
      teams.items.splice(at, 0, doc.createNode(key));
      break;
    }
    case "remove": {
      const at = indexOf(teams, op.symbol);
      if (at < 0) return { ok: false, error: `${op.symbol} is not tracked` };
      if (teams.items.length === 1) return { ok: false, error: "Keep at least one team" };
      teams.items.splice(at, 1);
      break;
    }
    case "move": {
      const at = indexOf(teams, op.symbol);
      if (at < 0) return { ok: false, error: `${op.symbol} is not tracked` };
      const [node] = teams.items.splice(at, 1);
      teams.items.splice(Math.min(op.index, teams.items.length), 0, node);
      break;
    }
  }
  return { ok: true, text: doc.toString({ lineWidth: 0 }) };
}

// A team is `league/TEAM` or `{ league, team }`; aliases and case do not matter.
function indexOf(teams: YAMLSeq, wanted: string): number {
  const at = wanted.lastIndexOf("/");
  if (at < 0) return -1;
  const key = teamKey({ league: wanted.slice(0, at), team: wanted.slice(at + 1) });
  return teams.items.findIndex((item) => {
    if (isScalar(item) && typeof item.value === "string") {
      const split = item.value.lastIndexOf("/");
      return split > 0 && teamKey({ league: item.value.slice(0, split), team: item.value.slice(split + 1) }) === key;
    }
    if (isMap(item)) {
      const league = item.get("league");
      const team = item.get("team");
      return typeof league === "string" && typeof team === "string" && teamKey({ league, team }) === key;
    }
    return false;
  });
}
