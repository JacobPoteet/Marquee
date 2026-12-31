import { useCallback, useEffect, useRef, useState } from "react";
import type { JournalInfo } from "../../shared/journal.ts";
import { wordsIn } from "../../shared/journal.ts";
import type { Change, Proof } from "../../shared/proof.ts";
import { mendTime } from "./rules.ts";

// The morning's writing as this screen holds it: what was typed, saved on the
// server every moment or so, and where the finished page has got to. Null
// when this browser may not write here, which leaves writing by hand.

export type JournalApi = {
  text: string;
  words: number;
  sent: JournalInfo["sent"];
  left: JournalInfo["left"];
  // Saving to Day One right now.
  busy: boolean;
  // On the way there: Claude is reading the page, and then its corrections
  // are landing. The text stays as typed until the page is saved.
  proof: { changes: Change[] | null } | null;
  problem: string | null;
  type: (text: string) => void;
  // Whether this entry answers the day's passage. Each new one starts without.
  response: boolean;
  respond: (response: boolean) => void;
  // True once the page is safe with Day One's tool on this PC.
  save: () => Promise<boolean>;
  retry: () => void;
  // Opens the page just saved again, with `typed` after its last word. If it
  // has gone to Day One by now, `typed` begins the next page. True once there
  // is a page to go on with, for the first to ask.
  reopen: (typed?: string) => Promise<boolean>;
  // Has Claude read the page just saved once more, when it could not before,
  // and saves it again.
  recheck: () => Promise<void>;
  // Or sends it to Day One as it was typed, without the wait.
  sendNow: () => void;
  // An earlier day's words that were never saved.
  saveLeft: (day: string) => void;
};

const KEEP_MS = 500;
const AGAIN_MS = 4000;
// How often to ask after a page, by where it has got to.
const ASK_MS = { held: 5000, sending: 1200, waiting: 30_000 };
// A request that outlives its page may carry no more than 64 KB.
const LAST_GASP = 60_000;
const LOST = "Marquee is not answering. Your words are still on this screen";

export function useJournal(on: boolean, day: string | null, unlocked: boolean, proofread: boolean): JournalApi | null {
  const [info, setInfo] = useState<JournalInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [proof, setProof] = useState<JournalApi["proof"]>(null);
  // Typed and not yet on the server, and the request carrying it.
  const unkept = useRef<{ day: string; text: string; response: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flight = useRef<Promise<void>>(Promise.resolve());
  // Typed while a saved page is being opened again, which has no field yet.
  const early = useRef<string | null>(null);

  const flush = useCallback(function flush(last = false): Promise<void> {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    // One after another, so an older page never lands on a newer one.
    const go = async () => {
      const next = unkept.current;
      if (!next) return;
      unkept.current = null;
      const error = (await send("keep", next, last && next.text.length < LAST_GASP / 3)).error;
      if (!error) return setProblem(null);
      unkept.current ??= next;
      setProblem(error);
      timer.current ??= setTimeout(() => void flush(), AGAIN_MS);
    };
    return (flight.current = last ? go() : flight.current.then(go));
  }, []);

  const look = useCallback(async (which: string) => {
    try {
      const response = await fetch(`/api/journal/page?day=${which}`, { signal: AbortSignal.timeout(6000) });
      if (!response.ok) {
        if (response.status === 409) setProblem(((await response.json()) as { error: string }).error);
        return null;
      }
      return (await response.json()) as JournalInfo;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    if (!on || !day) return;
    let live = true;
    void flight.current.then(() => look(day)).then((next) => {
      // What was typed or chosen while the answer was on its way is newer, and
      // the server knows no choice made before the first word.
      if (live)
        setInfo((current) => {
          if (!next || current?.day !== day) return next;
          if (unkept.current?.day === day) return { ...next, text: current.text, response: current.response };
          return next.text === "" && current.text === "" ? { ...next, response: current.response } : next;
        });
    });
    return () => {
      live = false;
      void flush();
    };
  }, [on, day, unlocked, look, flush]);

  // A closed window or a put-away one keeps what was typed.
  useEffect(() => {
    if (!on) return;
    const away = () => document.visibilityState === "hidden" && void flush(true);
    const gone = () => void flush(true);
    document.addEventListener("visibilitychange", away);
    window.addEventListener("pagehide", gone);
    return () => {
      document.removeEventListener("visibilitychange", away);
      window.removeEventListener("pagehide", gone);
    };
  }, [on, flush]);

  // Follow a page on its way.
  const state = info?.sent?.state;
  useEffect(() => {
    if (!on || !day || !state || !(state in ASK_MS)) return;
    const id = setInterval(() => void look(day).then((next) => next && setInfo((current) => (current?.day === day ? { ...current, sent: next.sent } : current))), ASK_MS[state as keyof typeof ASK_MS]);
    return () => clearInterval(id);
  }, [on, day, state, look]);

  const keep = useCallback(
    (text: string, response: boolean) => {
      if (!day) return;
      unkept.current = { day, text, response };
      setInfo((current) => current && { ...current, text, response });
      timer.current ??= setTimeout(() => void flush(), KEEP_MS);
    },
    [day, flush],
  );

  const step = useCallback(
    async (what: "save" | "retry" | "send", which: string) => {
      setBusy(true);
      await flush();
      let read: Proof | null = null;
      if (what === "save" && proofread && !unkept.current) {
        const shown = which === day;
        if (shown) setProof({ changes: null });
        read = await correct(which);
        if (shown && read && read.changes.length > 0) {
          setProof({ changes: read.changes });
          await new Promise((done) => setTimeout(done, mendTime(read!.changes.length)));
        }
      }
      const { error, info: next } = unkept.current ? { error: LOST, info: null } : await send(what, { day: which });
      // Only the day on the page can be checked again, so an earlier one has
      // nothing to wait for.
      if (what === "save" && which !== day && read?.problem && !error) await send("send", { day: which });
      // The day's own page says so itself, for as long as it is shown.
      setProblem(error ?? (read?.problem && which !== day ? `Saved as you typed it. ${read.problem}` : null));
      if (next && which === day) setInfo((current) => ({ ...next, left: current?.left ?? next.left }));
      // Not saved after all, so the corrected page is the one to go on with.
      else if (read && read.changes.length > 0 && which === day) setInfo((current) => (current?.day === day ? { ...current, text: read!.text } : current));
      setProof(null);
      setBusy(false);
      return error === null;
    },
    [day, flush, proofread],
  );

  const reopen = useCallback(
    async (typed = "") => {
      if (early.current !== null) {
        early.current += typed;
        return false;
      }
      if (!day) return false;
      early.current = typed;
      await flush();
      const { error, info: next } = await send("reopen", { day });
      const more = early.current;
      early.current = null;
      if (next) setInfo((current) => ({ ...next, left: current?.left ?? next.left }));
      if (more) keep((next?.text ?? "") + more, next?.response ?? false);
      setProblem(error && !more ? error : null);
      return next !== null || more !== "";
    },
    [day, flush, keep],
  );

  // The page comes back as it was typed and is saved from there, so its
  // corrections land in sight like any others.
  const recheck = useCallback(async () => {
    if (!day) return;
    setBusy(true);
    const { error, info: next } = await send("reopen", { day });
    if (next) {
      setInfo((current) => ({ ...next, left: current?.left ?? next.left }));
      await step("save", day);
      return;
    }
    // Gone to Day One since the screen last looked.
    setProblem(error);
    const now = await look(day);
    if (now) setInfo((current) => (current?.day === day ? { ...current, sent: now.sent } : current));
    setBusy(false);
  }, [day, step, look]);

  if (!on || !info || info.day !== day) return null;
  return {
    text: info.text,
    words: wordsIn(info.text),
    sent: info.sent,
    left: info.left,
    busy,
    proof,
    problem,
    type: (text) => keep(text, info.response),
    response: info.response,
    respond: (response) => keep(info.text, response),
    save: () => step("save", info.day),
    retry: () => void step("retry", info.day),
    reopen,
    recheck,
    sendNow: () => void step("send", info.day),
    saveLeft: (which) => void step("save", which).then((ok) => ok && setInfo((current) => current && { ...current, left: current.left.filter((each) => each.day !== which) })),
  };
}

// Null when Marquee did not answer, which the save that follows will say.
async function correct(day: string): Promise<Proof | null> {
  try {
    const response = await fetch("/api/journal/proof", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ day }) });
    return response.ok ? ((await response.json()) as Proof) : null;
  } catch {
    return null;
  }
}

async function send(what: "keep" | "save" | "reopen" | "send" | "retry", body: { day: string; text?: string; response?: boolean }, keepalive = false): Promise<{ error: string | null; info: JournalInfo | null }> {
  try {
    const response = await fetch(`/api/journal/${what}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), keepalive });
    const answer = (await response.json()) as { error?: string };
    return response.ok ? { error: null, info: what === "keep" ? null : (answer as JournalInfo) } : { error: answer.error ?? LOST, info: null };
  } catch {
    return { error: LOST, info: null };
  }
}
