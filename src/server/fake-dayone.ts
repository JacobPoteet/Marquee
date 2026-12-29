import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Stands in for Day One's command line tool in tests, and in a browser with
// MARQUEE_DAYONE=src/server/fake-dayone.ts and DAYONE_CONFIG_DIR set to a
// scratch folder. It answers in the real tool's shapes, and like it a sync
// with no network says all is well and leaves the queue as it was.
// fake-dayone.json in that folder holds what it knows, and what to pretend:
// `offline`, `refuses`, `signedOut`, and `slow` in ms.

type Entry = { journal: string; date: string; zone: string; tag: string | null; body: string };
type State = {
  offline?: boolean;
  refuses?: boolean;
  signedOut?: boolean;
  slow?: number;
  journals: { id: string; name: string }[];
  entries: Record<string, Entry>;
  queue: { id: string; status: string; last_error: string | null }[];
  sent: string[];
};

const file = join(process.env.DAYONE_CONFIG_DIR!, "fake-dayone.json");
const state: State = { journals: [{ id: "j1", name: "Journal" }, { id: "j2", name: "Dreams" }], entries: {}, queue: [], sent: [], ...read() };
const args = process.argv.slice(2);
const flag = (name: string) => args.find((arg) => arg.startsWith(`${name}=`))?.slice(name.length + 1) ?? (args.includes(name) ? args[args.indexOf(name) + 1]! : null);

if (state.signedOut) stop("no active session; run `dayone auth login` first");
switch (`${args[0]} ${args[1] ?? ""}`.trim()) {
  case "list journals":
    say({ ok: true, count: state.journals.length, has_more: false, items: state.journals });
    break;
  case "entry write": {
    const id = flag("--entry-id")!;
    const journal = flag("--journal-id")!;
    const body = readFileSync(0, "utf8");
    if (!body.trim()) stop("entry body cannot be empty");
    state.entries[id] = { journal, date: flag("--date")!, zone: flag("--time-zone")!, tag: flag("--tag"), body };
    const outbox = `entry:${journal}:${id}`;
    state.queue = [...state.queue.filter((item) => item.id !== outbox), { id: outbox, status: "pending", last_error: null }];
    keep();
    say({ ok: true, journal_id: journal, entry_id: id, queued: true, outbox_id: outbox, synced: false });
    break;
  }
  case "outbox list":
    say({ ok: true, count: state.queue.length, items: state.queue });
    break;
  case "outbox retry":
    for (const item of state.queue) if (item.id === flag("--id")) item.status = "pending";
    keep();
    say({ ok: true, queued: true });
    break;
  case "sync":
    setTimeout(() => {
      // Read again: something may have been written meanwhile.
      const now: State = { ...state, ...read() };
      state.entries = now.entries;
      if (now.refuses) state.queue = now.queue.map((item) => ({ ...item, status: "failed", last_error: "server rejected entry update" }));
      else if (now.offline) state.queue = now.queue;
      else {
        state.sent = [...now.sent, ...now.queue.map((item) => item.id)];
        state.queue = [];
      }
      keep();
      say({ ok: true, locked: false, fatal_error: null, resources: [] });
    }, state.slow ?? 0);
    break;
  default:
    stop(`unrecognized subcommand '${args.join(" ")}'`);
}

function read(): Partial<State> {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as State;
  } catch {
    return {};
  }
}

function keep(): void {
  writeFileSync(file, JSON.stringify(state, null, 1));
}

function say(answer: unknown): void {
  process.stdout.write(`${JSON.stringify(answer)}\n`);
}

function stop(words: string): never {
  process.stderr.write(`${words}\n`);
  process.exit(1);
}
