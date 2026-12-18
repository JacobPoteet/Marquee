import { describe, expect, it } from "vitest";
import type { Widget, WidgetStates } from "../shared/schema.ts";
import { statusOf } from "./WidgetMenu.tsx";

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
