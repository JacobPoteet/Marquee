import type { Ends, Outing } from "./schema.ts";
import type { Span } from "./outlook.ts";

// Finds the best time left today to go outside, such as for a walk. It looks
// at every start from now, a quarter of an hour apart, that gets back before
// sunset, and weighs the rain or snow, how warm it feels, the wind and what
// the calendar holds. Winter is what it is for: a day with a few good hours
// of light, where putting the walk off is how it gets missed. So of two times
// about as good the earlier one wins, and there is a last call.

const MIN = 60_000;
const HOUR = 60 * MIN;
const STEP = 15 * MIN;
// The last call comes this long before the last start that still works.
export const LAST_CALL = 45 * MIN;
// A later time must beat an earlier one by this much to be worth the wait,
// and once it has said to go, by more, so a new forecast does not dither.
const WORTH = { waiting: 0.4, going: 1 };
// What each hour of waiting costs.
const LATENESS = 0.1;

export type Busy = { from: number; to: number };

export type Ask = {
  now: number;
  // How long it takes, in ms.
  length: number;
  sun: { rise: number; set: number } | null;
  spans: readonly Span[];
  busy: readonly Busy[];
  // When the day is over for reminders, which bounds a summer evening.
  quiet: number;
  units: "F" | "C";
  // It said to go at the last look.
  going?: boolean;
};

const ICE = [56, 57, 66, 67];
const SNOW = [71, 73, 75, 77, 85, 86];
// How much each kind of weather spoils going out, when it is certain. Snow is
// easier to walk in than rain.
const SPOILS: Record<number, number> = { 51: 1.2, 53: 1.6, 55: 2.2, 61: 2, 63: 3.2, 65: 5, 71: 1, 73: 2, 75: 3.6, 77: 1, 80: 2, 81: 3.2, 82: 5, 85: 1.2, 86: 3.6 };

// How wet an hour is: up to DRY is dry, up to DAMP a coat and boots handle,
// and past that it is no weather to go out in.
const DRY = 0.8;
const DAMP = 3;

function wetness({ code, chance }: Span): number {
  // One forecast may say rain while most of the others stay dry.
  const sure = Math.min(1, Math.max(0.35, chance / 60));
  if (ICE.includes(code)) return Math.max(DRY + 0.1, 6 * sure);
  if (code >= 95) return Math.max(DAMP, 8 * sure);
  return Math.max((SPOILS[code] ?? 0) * sure, (chance - 20) / 40, 0);
}

const COLDEST = -10;
const HOTTEST = 105;

// 0 fine, 1 wet but walkable, 2 stay in.
function tier(span: Span): 0 | 1 | 2 {
  if (span.feels <= COLDEST || span.feels >= HOTTEST) return 2;
  const wet = wetness(span);
  return wet <= DRY ? 0 : wet < DAMP ? 1 : 2;
}

function discomfort({ feels, gust, code }: Span): number {
  const cold = Math.max(0, (45 - feels) / 15);
  const hot = Math.max(0, (feels - 78) / 8);
  const wind = Math.max(0, (gust - 25) / 10);
  const sky = code === 3 ? 0.2 : code === 45 || code === 48 ? 0.3 : 0;
  return cold + hot + wind + sky;
}

function endOf(span: Span): Ends {
  if (span.feels <= COLDEST) return "cold";
  if (span.feels >= HOTTEST) return "heat";
  if (ICE.includes(span.code)) return "ice";
  if (span.code >= 95) return "storm";
  return SNOW.includes(span.code) ? "snow" : "rain";
}

type Start = { at: number; tier: 0 | 1 | 2; cost: number };

export function outingOf(ask: Ask): Outing {
  const { now, length, sun, spans, busy, quiet, units, going = false } = ask;
  const over = (from: number, to: number) => spans.filter((span) => span.from < to && span.to > from);
  const judge = (at: number): Start => {
    const met = over(at, at + length);
    if (met.length === 0) return { at, tier: 0, cost: ((at - now) / HOUR) * LATENESS };
    // By how much of the outing each hour covers.
    const share = (span: Span) => (Math.min(span.to, at + length) - Math.max(span.from, at)) / length;
    const cost = met.reduce((sum, span) => sum + share(span) * (discomfort(span) + wetness(span) / 2), 0);
    return { at, tier: Math.max(...met.map(tier)) as Start["tier"], cost: cost + ((at - now) / HOUR) * LATENESS };
  };
  const set = sun?.set ?? null;
  const base = { set: set === null ? null : new Date(set).toISOString(), units };
  const iso = (at: number) => new Date(at).toISOString();
  // How it is at a start: what it feels like, and the worst of its weather.
  const air = (at: number) => {
    const met = over(at, at + length);
    if (met.length === 0) return { feels: null, code: null };
    const feels = met.reduce((sum, span) => sum + span.feels, 0) / met.length;
    const worst = met.reduce((a, b) => (wetness(b) > wetness(a) ? b : a));
    return { feels: Math.round(units === "C" ? ((feels - 32) * 5) / 9 : feels), code: worst.code };
  };

  // Every start with the light to finish by.
  const light = Math.min(set ?? Infinity, quiet + length);
  const opens = Math.max(now, sun?.rise ?? now);
  const times = [opens];
  for (let at = Math.floor(opens / STEP) * STEP + STEP; at + length <= light; at += STEP) times.push(at);
  const lit = times.filter((at) => at + length <= light);

  if (lit.length === 0) {
    const [tonight] = over(now, now + 1);
    const kind = tonight && tier(tonight) === 2 ? "stay" : "dark";
    return { kind, at: iso(now), until: null, ends: kind === "stay" ? endOf(tonight!) : null, by: null, ...air(now), damp: tonight ? tier(tonight) === 1 : false, ...base };
  }

  const taken = (at: number) => busy.some((event) => event.from < at + length && event.to > at);
  // A day booked solid still gets its best time.
  const free = lit.filter((at) => !taken(at));
  const starts = (free.length > 0 ? free : lit).map(judge);
  const best = Math.min(...starts.map((start) => start.tier)) as Start["tier"];
  if (best === 2) {
    const worst = over(opens, light).reduce((a, b) => (wetness(b) > wetness(a) ? b : a));
    return { kind: "stay", at: iso(now), until: null, ends: endOf(worst), by: null, ...air(now), damp: false, ...base };
  }

  const good = starts.filter((start) => start.tier === best);
  const lowest = Math.min(...good.map((start) => start.cost));
  const pick = good.find((start) => start.cost <= lowest + (going ? WORTH.going : WORTH.waiting))!;
  const by = good.at(-1)!.at;
  const here = pick.at === now;

  // Where the good stretch from a start runs out, and why.
  const stretch = (from: number): { until: number; ends: Ends } => {
    const spoiled = spans.find((span) => span.to > from && span.from >= from && tier(span) > best);
    const booked = free.length > 0 ? busy.filter((event) => event.from >= from).sort((a, b) => a.from - b.from)[0] : undefined;
    const outs: { until: number; ends: Ends }[] = [{ until: light, ends: light === set ? "dark" : "quiet" }];
    if (spoiled) outs.push({ until: spoiled.from, ends: endOf(spoiled) });
    if (booked) outs.push({ until: booked.from, ends: "busy" });
    return outs.reduce((a, b) => (b.until < a.until ? b : a));
  };

  const last = good[0]!.at === now && now >= by - LAST_CALL;
  const at = last ? now : pick.at;
  const { until, ends } = stretch(last ? by : at);
  return { kind: last ? "last" : here ? "go" : "wait", at: iso(at), until: iso(until), ends, by: iso(by), ...air(at), damp: best === 1, ...base };
}
