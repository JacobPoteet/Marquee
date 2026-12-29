import { describe, expect, it } from "vitest";
import type { Widget, WidgetStates } from "../shared/schema.ts";
import type { Field } from "../shared/fields.ts";
import { fieldsOf } from "../server/fields.ts";
import { habitId } from "../widgets/habits/schema.ts";
import { draftOf, statusOf, valueOf } from "./WidgetMenu.tsx";

describe("statusOf", () => {
  const widgets = [{ id: "0.stocks", type: "stocks", show: "always" }, { id: "0.pihole", type: "pihole", show: "standby", rotate: true }, { id: "0.github", type: "github", show: "standby", rotate: false }] as Widget[];
  const line = (index: number, state: object, hidden: number[] = []) => statusOf(widgets[index]!, index, widgets, { [widgets[index]!.id]: { status: "ok", every: 1, ...state } } as WidgetStates, new Set(hidden));

  it("says why a standby tile is up, and whose place it has", () => {
    expect(line(1, { turn: "turn" })).toBe("On the wall for its turn");
    expect(line(1, { turn: "new", takes: "0.stocks" })).toBe("On the wall with something new, in Markets's place");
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

describe("the habits form", () => {
  const field = fieldsOf("habits").fields.find(({ key }) => key === "habits") as Field;
  type Row = { name: string; was?: string };
  const open = (rows: Row[]) => draftOf(field, rows) as Row[];
  const saved = (rows: Row[]) => valueOf(field, rows) as Row[];

  it("keeps a renamed habit's history, wherever its row has moved", () => {
    const [walk, journal] = open([{ name: "Walk" }, { name: "Journal" }]);
    const rows = saved([journal!, { ...walk!, name: "Long walk" }]);
    expect(rows).toEqual([{ name: "Journal" }, { name: "Long walk", was: "Walk" }]);
    expect(rows.map(habitId)).toEqual(["journal", "walk"]);
  });

  it("keeps the first name through a second rename, and drops it once the name is back", () => {
    const [walk] = open([{ name: "Long walk", was: "Walk" }]);
    expect(saved([{ ...walk!, name: "Evening walk" }])).toEqual([{ name: "Evening walk", was: "Walk" }]);
    expect(saved([{ ...walk!, name: "Walk" }])).toEqual([{ name: "Walk" }]);
  });

  it("leaves a new or unchanged habit with nothing to remember", () => {
    const [blank] = open([{} as Row]);
    expect(saved([{ ...blank!, name: "Stretch" }])).toEqual([{ name: "Stretch" }]);
    expect(saved(open([{ name: "Walk" }]))).toEqual([{ name: "Walk" }]);
  });
});
