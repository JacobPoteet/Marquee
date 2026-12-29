import { isMap, isScalar, type YAMLSeq } from "yaml";
import { z } from "zod";
import { editList, listEdit, type EditResult } from "../../server/edit-yaml.ts";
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

export const teamEdit = listEdit(teamText);

export type TeamEdit = z.infer<typeof teamEdit>;

export const teamKey = (team: Pick<Team, "league" | "team">) => `${leagueOf(team.league)?.key ?? team.league.toLowerCase()}/${team.team.toUpperCase()}`;

export function applyTeamEdit(text: string, { op, ...place }: TeamEdit): EditResult {
  const named = op.op === "add" ? { ...op, symbol: teamKey(op.symbol) } : op;
  return editList(text, { ...place, op: named }, { type: "sports", key: "teams", one: "team", find: indexOf });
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
