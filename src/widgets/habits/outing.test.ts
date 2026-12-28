import { describe, expect, it } from "vitest";
import { outingOf, type Ask, type Busy } from "./outing.ts";
import { spansOf, type Span } from "./outlook.ts";
import type { HabitState, Outing } from "./schema.ts";
import { headline, outingLines } from "./words.ts";

// A late December day: the sun is up from 7:42 to 5:02.
const at = (time: string) => new Date(2026, 11, 28, ...(time.split(":").map(Number) as [number, number])).getTime();
const sun = { rise: at("7:42"), set: at("17:02") };
const HOUR = 3_600_000;

type Weather = Partial<Pick<Span, "feels" | "code" | "chance" | "gust">>;
// Hours of the day by when they start; the rest are dry, grey and 34°.
const day = (hours: Record<number, Weather> = {}, rest: Weather = {}): Span[] =>
  Array.from({ length: 24 }, (_, h) => ({ from: at(`${h}:00`), to: at(`${h}:00`) + HOUR, feels: 34, code: 3, chance: 0, gust: 5, ...rest, ...hours[h] }));
const range = (from: number, to: number, weather: Weather) => Object.fromEntries(Array.from({ length: to - from }, (_, i) => [from + i, weather]));
const meeting = (from: string, to: string): Busy => ({ from: at(from), to: at(to) });

const ask = (now: string, spans: Span[], more: Partial<Ask> = {}) => outingOf({ now: at(now), length: 30 * 60_000, sun, spans, busy: [], quiet: at("20:00"), units: "F", ...more });
const hm = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace(":00", "").toLowerCase() : null);
const walk = (outing: Outing): HabitState => ({ id: "walk", name: "Walk", ticks: "hand", done: false, missed: false, streak: 4, best: 9, atRisk: false, kept: 10, of: 20, days: "", outing });
const said = (outing: Outing, now: string) => [headline(walk(outing)), ...outingLines(outing, (iso) => hm(iso)!, at(now), { streak: 4 })].join(" | ");

const SNOW: Weather = { code: 73, chance: 90, feels: 27 };
const LIGHT_SNOW: Weather = { code: 71, chance: 80, feels: 28 };
const RAIN: Weather = { code: 63, chance: 95, feels: 38 };

describe("the best time to go out", () => {
  it("says go on a dry day, and that the sun sets early", () => {
    const outing = ask("11:00", day());
    expect(outing.kind).toBe("go");
    expect(said(outing, "11:00")).toBe("Time for a walk | Dry until sunset. | Feels like 34°. Sunset is at 5:02 pm.");
  });

  it("goes before the snow, and says when it starts", () => {
    const outing = ask("11:00", day(range(14, 24, SNOW)));
    expect([outing.kind, hm(outing.until), outing.ends]).toEqual(["go", "2 pm", "snow"]);
    expect(said(outing, "11:00")).toContain("Dry until 2 pm, then snow.");
  });

  it("waits for the rain to stop", () => {
    const outing = ask("9:00", day(range(8, 13, RAIN)));
    expect([outing.kind, hm(outing.at)]).toEqual(["wait", "1 pm"]);
    expect(said(outing, "9:00")).toContain("Best from 1 pm, dry and feels like 34°.");
  });

  it("waits for the warm part of a bitter morning, and not for a degree or two", () => {
    const bitter = day({ ...range(0, 11, { feels: 5 }), ...range(11, 13, { feels: 18 }), ...range(13, 17, { feels: 32 }) });
    const outing = ask("9:00", bitter);
    expect([outing.kind, hm(outing.at)]).toEqual(["wait", "1 pm"]);
    expect(ask("9:00", day({ 14: { feels: 37 } })).kind).toBe("go");
  });

  it("once it has said to go, does not take it back for a small change", () => {
    const spans = day({ ...range(11, 13, { feels: 24 }), ...range(13, 17, { feels: 34 }) });
    expect(ask("11:00", spans).kind).toBe("wait");
    expect(ask("11:00", spans, { going: true }).kind).toBe("go");
  });

  it("gives a last call while there is still time to be back before dark", () => {
    expect(ask("15:44", day()).kind).toBe("go");
    const outing = ask("15:50", day());
    expect([outing.kind, hm(outing.by)]).toEqual(["last", "4:30 pm"]);
    expect(said(outing, "15:50")).toBe("Last light for a walk | Leave by 4:30 pm to be back before sunset at 5:02 pm. | Dry, feels like 34°.");
  });

  it("gives the last call early when the rest of the day is wet", () => {
    const outing = ask("12:50", day(range(14, 24, RAIN)));
    expect([outing.kind, hm(outing.by), outing.ends]).toEqual(["last", "1:30 pm", "rain"]);
    expect(said(outing, "12:50")).toContain("Last dry spell for a walk | Leave by 1:30 pm, before the rain at 2 pm.");
  });

  it("takes light snow when nothing drier is left, and says so", () => {
    const outing = ask("11:00", day({}, LIGHT_SNOW));
    expect([outing.kind, outing.damp]).toEqual(["go", true]);
    expect(said(outing, "11:00")).toBe("Time for a walk | Light snow. | Feels like 28°. Sunset is at 5:02 pm.");
  });

  it("prefers a dry hour to a snowy one", () => {
    const outing = ask("10:00", day({ ...range(0, 24, LIGHT_SNOW), 14: { chance: 5 } }));
    expect([outing.kind, hm(outing.at), outing.damp]).toEqual(["wait", "2 pm", false]);
  });

  it("never sends anyone out into freezing rain, a storm or deep cold", () => {
    for (const [weather, ends] of [[{ code: 66, chance: 90 }, "ice"], [{ code: 95, chance: 80 }, "storm"], [{ feels: -20 }, "cold"]] as const) {
      const outing = ask("11:00", day({}, weather));
      expect([outing.kind, outing.ends]).toEqual(["stay", ends]);
    }
    expect(said(ask("11:00", day({}, { code: 66, chance: 90 })), "11:00")).toContain("Freezing rain today. Stay in. | One day off keeps your streak.");
  });

  it("fits between meetings", () => {
    const outing = ask("11:00", day(), { busy: [meeting("10:30", "12:00"), meeting("13:00", "14:00")] });
    expect([outing.kind, hm(outing.at), hm(outing.until), outing.ends]).toEqual(["wait", "12 pm", "1 pm", "busy"]);
    const free = ask("12:00", day(), { busy: [meeting("13:00", "14:00")] });
    expect(said(free, "12:00")).toContain("Dry, and you’re free until 1 pm.");
    expect(ask("16:00", day(), { busy: [meeting("8:00", "19:00")] }).kind).toBe("last");
  });

  it("says a short one counts once the light is going, and after dark", () => {
    const late = ask("16:45", day());
    expect(said(late, "16:45")).toBe("Still time for a walk | The sun sets at 5:02 pm. A short one still counts. | Dry, feels like 34°.");
    expect(said(ask("18:00", day()), "18:00")).toContain("The sun set at 5:02 pm.");
    expect(ask("18:00", day({}, { code: 66, chance: 100 })).kind).toBe("stay");
  });

  it("waits for sunrise", () => {
    const outing = ask("6:00", day());
    expect([outing.kind, hm(outing.at)]).toEqual(["wait", "7:42 am"]);
  });

  it("goes by the sun alone with no forecast", () => {
    const outing = ask("11:00", []);
    expect([outing.kind, outing.feels]).toEqual(["go", null]);
    expect(said(outing, "11:00")).toBe("Time for a walk | Sunset is at 5:02 pm.");
    expect(said(ask("16:10", []), "16:10")).toBe("Last light for a walk | Leave by 4:30 pm to be back before sunset at 5:02 pm.");
  });

  it("stops at the quiet hour on a long summer evening", () => {
    const outing = ask("19:00", day({}, { feels: 72, code: 1 }), { sun: { rise: at("5:45"), set: at("20:55") } });
    expect([outing.kind, hm(outing.by)]).toEqual(["go", "8 pm"]);
  });

  it("reads celsius for a wall that uses it", () => {
    expect(ask("11:00", day({}, { feels: 32 }), { units: "C" }).feels).toBe(0);
  });
});

describe("the forecast", () => {
  it("puts an hour's rain in the hour before its time, as Open-Meteo means it", () => {
    const t = at("14:00") / 1000;
    const spans = spansOf({ time: [t, t + 3600, t + 7200], apparent_temperature: [30, 34, 40], precipitation_probability: [0, 90, null], weather_code: [3, 63, 2], wind_gusts_10m: [5, 20, 6] });
    expect(spans).toEqual([
      { from: at("14:00"), to: at("15:00"), feels: 32, code: 63, chance: 90, gust: 20 },
      { from: at("15:00"), to: at("16:00"), feels: 37, code: 2, chance: 0, gust: 6 },
    ]);
  });
});
