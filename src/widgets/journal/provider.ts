import type { Provider } from "../provider.ts";
import type { WidgetOf } from "../schemas.ts";
import { memoriesOf, writing } from "./days.ts";
import type { JournalData } from "./schema.ts";

type Journal = WidgetOf<"journal">;

const MIN = 60_000;
// The day turns by the clock, so the tile is worked out afresh this often.
// It costs nothing: entries are read again only after a sync.
const EVERY = 5 * MIN;
const RETRY = 5 * MIN;

// Which days have an entry, from the server around the provider. `words` is
// for the streak and the map, and `memories` for the years past: Day One can
// keep a journal out of either.
export type History = { words: ReadonlyMap<string, number>; memories: ReadonlySet<string> };
export type JournalSource = {
  today: () => string;
  history: (widget: Journal) => Promise<History>;
  // Brings in entries written elsewhere. False when it could not.
  pull: () => Promise<boolean>;
  behind: () => string | null;
  subscribe: (listener: () => void) => () => void;
};

// Stands in where there is no server around it, such as the demo.
const NOWHERE: JournalSource = {
  today: () => "2026-01-01",
  history: async () => ({ words: new Map(), memories: new Set() }),
  pull: async () => true,
  behind: () => null,
  subscribe: () => () => undefined,
};

export function journalProvider(source: JournalSource = NOWHERE): Provider<Journal> {
  return {
    every: () => EVERY,
    async fetch(widget) {
      const { words, memories } = await source.history(widget);
      const today = source.today();
      return { today, ...writing(words, today), memories: widget.on_this_day ? memoriesOf(memories, today) : null, behind: source.behind() } satisfies JournalData;
    },
    // Syncs beside the checks, so the tile never waits for the network.
    listen(widget, { signal, wake }) {
      signal.addEventListener("abort", source.subscribe(wake));
      let timer: ReturnType<typeof setTimeout> | undefined;
      signal.addEventListener("abort", () => clearTimeout(timer));
      const look = async () => {
        const well = await source.pull();
        if (!signal.aborted) timer = setTimeout(() => void look(), well ? widget.sync * MIN : RETRY);
      };
      void look();
    },
    // Something to look back on is news once, as its day begins.
    news: (_widget, { memories, today }) => (memories ? [{ key: `${memories.kind} ${today}` }] : []),
  };
}
