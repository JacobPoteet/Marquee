import { describe, expect, it } from "vitest";
import { parseConfig } from "../../server/config.ts";
import { exampleWithWidget } from "../example.ts";
import { addDays } from "../habits/streak.ts";
import { levelOf, memoriesOf, WEEKS, writing, writtenDays } from "./days.ts";
import { journalProvider } from "./provider.ts";
import type { JournalData } from "./schema.ts";
import { ago, mediaLine, todayLine } from "./words.ts";

const words = (...days: string[]) => new Map(days.map((day) => [day, 50]));

describe("the map", () => {
  it("runs 53 weeks from a Sunday to today, darker for more words", () => {
    // A Wednesday.
    const today = "2026-12-30";
    const { days } = writing(new Map([[today, 600], ["2026-12-28", 120], ["2026-12-26", 0]]), today);
    expect(days).toHaveLength((WEEKS - 1) * 7 + 4);
    expect(days.slice(-6)).toBe("-10204");
    expect([0, 99, 100, 250, 500].map(levelOf)).toEqual([1, 1, 2, 3, 4]);
    expect(writtenDays({ days, today })).toEqual(["2026-12-26", "2026-12-28", today]);
  });

  it("keeps a streak over one missed day, and leaves the future out", () => {
    const today = "2026-01-02";
    expect(writing(words("2026-01-01", "2025-12-31", "2025-12-29", "2026-01-05"), today)).toMatchObject({ streak: 3, best: 3, wrote: false, year: 1 });
    expect(writing(new Map(), today)).toMatchObject({ streak: 0, best: 0, year: 0 });
  });
});

describe("this day in years past", () => {
  const of = (today: string, ...days: string[]) => memoriesOf(new Set(days), today);

  it("takes the same date first, and never this year's", () => {
    expect(of("2026-07-04", "2026-07-04", "2024-07-04", "2021-07-04", "2025-07-05")).toEqual({ kind: "day", days: ["2024-07-04", "2021-07-04"] });
    expect(of("2026-07-04", "2026-07-02", "2026-07-04")).toBeNull();
    expect(of("2026-07-04")).toBeNull();
  });

  it("looks three days either side when no year has it, nearest first", () => {
    expect(of("2026-07-04", "2025-07-07", "2025-07-02", "2023-07-08")).toEqual({ kind: "week", days: ["2025-07-02"] });
    expect(of("2026-01-01", "2024-12-30")).toEqual({ kind: "week", days: ["2024-12-30"] });
  });

  it("brings the 29th of February round on the 28th, but for leap years", () => {
    expect(of("2026-02-28", "2024-02-29", "2025-02-28")).toEqual({ kind: "day", days: ["2025-02-28", "2024-02-29"] });
    expect(of("2028-02-28", "2024-02-29", "2025-02-28")).toEqual({ kind: "day", days: ["2025-02-28"] });
    expect(of("2028-02-29", "2024-02-29", "2025-02-28")).toEqual({ kind: "day", days: ["2024-02-29"] });
    expect(of("2028-02-29", "2025-02-27")).toEqual({ kind: "week", days: ["2025-02-27"] });
  });

  it("is news once a day", () => {
    const data = { today: "2026-07-04", memories: { kind: "day", days: ["2025-07-04"] } } as JournalData;
    const { news } = journalProvider();
    expect(news!({} as never, data, 0)).toEqual([{ key: "day 2026-07-04" }]);
    expect(news!({} as never, { ...data, memories: null }, 0)).toEqual([]);
  });
});

describe("the words", () => {
  it("say how long ago, by the calendar", () => {
    const today = "2026-03-01";
    expect(["2026-03-01", "2026-02-28", "2026-02-10", "2026-01-15", "2025-03-02", "2025-03-01", "2020-06-01"].map((day) => ago(day, today))).toEqual(["Today", "Yesterday", "19 days ago", "1 month ago", "11 months ago", "1 year ago", "5 years ago"]);
    expect(ago(addDays(today, -31), today)).toBe("1 month ago");
  });

  it("count what stays in Day One, and say what today needs", () => {
    expect(mediaLine({ photos: 2, videos: 1, audio: 0, files: 1 })).toBe("2 photos, 1 video and 1 file, in Day One");
    expect(mediaLine({ photos: 0, videos: 0, audio: 0, files: 0 })).toBeNull();
    expect(todayLine({ wrote: false, atRisk: true, streak: 12 })).toBe("Write today to keep your 12");
  });
});

it("loads from the example once uncommented", () => {
  const result = parseConfig(exampleWithWidget("journal"), {});
  expect(result.ok && result.config.pages.flatMap((page) => page.widgets).find((widget) => widget.type === "journal")).toMatchObject({ show: "standby", journals: ["Journal"], sync: 60 });
});
