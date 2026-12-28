import { condition } from "../weather/conditions.ts";
import type { Ends, HabitState, Outing } from "./schema.ts";

// What the tile and the daily page say, in plain sentences. `time` writes a
// clock time the way the wall does.

type Time = (at: string) => string;

// "a walk" from a habit called Walk; anything longer keeps its own name.
const oneWord = (name: string) => /^\p{L}+$/u.test(name.trim());
const article = (name: string) => `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name.trim().toLowerCase()}`;

export function headline(habit: HabitState): string {
  const { outing, name } = habit;
  if (!outing) return name;
  const it = oneWord(name) ? article(name) : null;
  switch (outing.kind) {
    case "last": {
      const what = outing.ends === "dark" ? "Last light" : outing.ends === "busy" || outing.ends === "quiet" ? "Last chance" : outing.damp ? "Last chance" : "Last dry spell";
      return it ? `${what} for ${it}` : `${name}: ${what.toLowerCase()}`;
    }
    case "dark":
      return it ? `Still time for ${it}` : name;
    default:
      return it ? `Time for ${it}` : name;
  }
}

const NEXT: Record<Ends, string> = {
  dark: "",
  quiet: "",
  busy: "",
  rain: "rain",
  snow: "snow",
  ice: "freezing rain",
  storm: "storms",
  cold: "dangerous cold",
  heat: "dangerous heat",
};

const capital = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
const feelsLike = ({ feels }: Outing) => (feels === null ? "" : `feels like ${feels}°`);
const wetWords = ({ code }: Outing) => (code === null || code < 51 ? "a chance of rain" : condition(code).words.toLowerCase());

// How long it holds: "Dry until 4 pm, then snow".
function stretchWords(outing: Outing, time: Time): string {
  const { until, ends, damp, code, feels } = outing;
  // Without a forecast only the light and the calendar are known.
  const known = feels !== null && code !== null;
  const sky = !known ? "" : damp ? capital(wetWords(outing)) : "Dry";
  if (!until || !ends) return sky;
  switch (ends) {
    case "dark":
      return known ? (damp ? sky : "Dry until sunset") : "";
    case "quiet":
      return known ? (damp ? sky : "Dry all evening") : "";
    case "busy":
      return `${known ? `${sky}, and you` : "You"}’re free until ${time(until)}`;
    default:
      return damp ? `${sky} until ${time(until)}, then worse` : `Dry until ${time(until)}, then ${NEXT[ends]}`;
  }
}

const join = (...parts: string[]) => {
  const said = parts.filter(Boolean);
  return said.length ? `${capital(said.join(", "))}.` : "";
};

// The sentences under a reminder.
export function outingLines(outing: Outing, time: Time, now: number, { streak = 0, atRisk = false, sunset: says = true }: { streak?: number; atRisk?: boolean; sunset?: boolean } = {}): string[] {
  const { kind, set, by } = outing;
  const down = set !== null && Date.parse(set) <= now;
  const sunset = set === null || !says ? "" : `Sunset is at ${time(set)}.`;
  switch (kind) {
    case "go":
      return [join(stretchWords(outing, time)), [join(feelsLike(outing)), sunset].filter(Boolean).join(" ")].filter(Boolean);
    case "wait": {
      const how = outing.feels === null ? "" : outing.damp ? `, with ${wetWords(outing)}` : ", dry";
      const warm = outing.feels === null ? "" : ` and feels like ${outing.feels}°`;
      return [`Best from ${time(outing.at)}${how}${warm}.`, sunset].filter(Boolean);
    }
    case "last": {
      const why = outing.ends === "dark" && set ? ` to be back before sunset at ${time(set)}` : outing.ends && NEXT[outing.ends] && outing.until ? `, before the ${NEXT[outing.ends]} at ${time(outing.until)}` : outing.ends === "busy" && outing.until ? `, before you’re busy at ${time(outing.until)}` : "";
      return [`Leave by ${time(by!)}${why}.`, outing.ends === "dark" ? join(outing.feels === null ? "" : outing.damp ? wetWords(outing) : "dry", feelsLike(outing)) : [join(feelsLike(outing)), sunset].filter(Boolean).join(" ")].filter(Boolean);
    }
    case "dark":
      return [down ? `The sun set at ${time(set!)}. A short one still counts.` : set ? `The sun sets at ${time(set)}. A short one still counts.` : "A short one still counts.", join(outing.feels === null ? "" : outing.damp ? wetWords(outing) : "dry", feelsLike(outing))].filter(Boolean);
    case "stay":
      return [`${outing.ends && NEXT[outing.ends] ? `${capital(NEXT[outing.ends])} today` : "Rough out there"}. Stay in.`, streak > 0 && !atRisk ? "One day off keeps your streak." : ""].filter(Boolean);
  }
}

// One line for the list, after the habit's name: the plan for going out,
// while it is undone. The daily page has the sunset beside it already.
export function planLine(habit: HabitState, time: Time, now: number, sunset = true): string {
  if (!habit.outing || habit.done) return "";
  const line = outingLines(habit.outing, time, now, { streak: habit.streak, atRisk: habit.atRisk, sunset }).join(" ");
  return line && `${habit.name}: ${line.charAt(0).toLowerCase()}${line.slice(1)}`;
}

export const awayLine = ({ name }: HabitState): string => (oneWord(name) ? `Out for ${article(name)}` : `Out: ${name}`);

export const dayCount = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

// Under a reminder with no weather to talk about.
export function streakLine({ streak, atRisk, best }: HabitState): string {
  if (atRisk) return `You missed yesterday. Today keeps your ${dayCount(streak)}.`;
  if (streak > 1) return `${dayCount(streak)} so far. Make it ${streak + 1}.`;
  if (streak === 1) return "One day in. Make it two.";
  return best > 0 ? "A good day to start again." : "A good day to start.";
}

const BOWS = ["Take a bow.", "Be proud of that.", "That’s a day well kept.", "Go on, take a bow.", "Nothing left to prove today."];
const NUMBERS = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight"];

// The same words all day, and other ones tomorrow.
export function bowOf(day: string, count: number): string {
  const n = Number(day.slice(-2)) + Number(day.slice(5, 7));
  const done = count === 1 ? "Done for today." : count === 2 ? "Both done." : `All ${(NUMBERS[count] ?? String(count)).toLowerCase()} done.`;
  return `${done} ${BOWS[n % BOWS.length]}`;
}

export function fullLine(full: number): string {
  return full >= 7 ? "Every day this week." : full > 1 ? `${NUMBERS[full]} full days out of the last seven.` : "A full day.";
}
