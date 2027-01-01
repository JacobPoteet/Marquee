import type { Activity, Provider, Providers, Spotlight } from "../widgets/provider.ts";

// A provider's rules, such as how busy its data is, run on the server's own
// timers, outside the check that `fetch` gets. One that threw there would stop
// the server and every other widget with it, and again after each restart
// while the same data stood. Guarded, a rule that fails gives the plain answer
// a widget without that rule would, and the log says which one it was.

type Report = (message: string, type: string, error: unknown) => void;
const warn: Report = (message) => console.warn(message);

export function guard(type: string, provider: Provider, report: Report = warn): Provider {
  // Rules run every few seconds, so each failure is told once.
  const told = new Set<string>();
  const safe = <A extends unknown[], R>(name: string, rule: (...args: A) => R, plain: R) => (...args: A): R => {
    try {
      return rule(...args);
    } catch (error) {
      const message = `${type}: ${name} failed: ${error instanceof Error ? error.message : String(error)}`;
      if (!told.has(message)) {
        told.add(message);
        report(message, type, error);
      }
      return plain;
    }
  };
  const { activity, spotlight } = provider;
  const every = safe("every", provider.every, 60_000);
  return {
    ...provider,
    every,
    ...(provider.enabled && { enabled: safe("enabled", provider.enabled, true) }),
    ...(provider.next && { next: (widget, data) => safe("next", provider.next!, every(widget))(widget, data) }),
    ...(provider.listen && { listen: safe("listen", provider.listen, undefined) }),
    ...(provider.idle && { idle: safe("idle", provider.idle, false) }),
    ...(provider.turn && { turn: safe("turn", provider.turn, false) }),
    ...(provider.news && { news: safe("news", provider.news, null) }),
    ...(activity && {
      activity: {
        ...activity,
        level: safe("activity", activity.level, "quiet"),
        ...(activity.grow && { grow: safe("grow", activity.grow, undefined) }),
      } satisfies Activity,
    }),
    ...(spotlight && {
      spotlight: {
        ...spotlight,
        has: safe("spotlight", spotlight.has, false),
        ...(spotlight.start && { start: safe("spotlight start", spotlight.start, undefined) }),
      } satisfies Spotlight,
    }),
  };
}

export const guardAll = (providers: Providers, report?: Report): Providers =>
  Object.fromEntries(Object.entries(providers).map(([type, provider]) => [type, guard(type, provider as Provider, report)])) as Providers;

// `work`, or a failure as soon as `signal` aborts, for a provider that never
// notices: a fetch stuck on a dropped line would hold its widget for good.
export function within<T>(signal: AbortSignal, work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason as Error);
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });
}
