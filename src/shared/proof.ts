// Correcting a journal page before it is saved. The server asks Claude Code
// (src/server/proofread.ts) and the writing screen shows each change land.

// `from` stood at `at` in the page as it was typed, and `to` takes its place.
export type Change = { at: number; from: string; to: string };

// What POST /api/journal/proof answers: the page as it now stands. A `problem`
// says why it was left as typed.
export type Proof = { text: string; changes: Change[]; problem: string | null };

// The one of those problems the screen can help with (Trouble.tsx).
export const SIGNED_OUT = "Claude Code is signed out on this PC";

export const MAX_PROMPT = 4000;

// What Claude is told, unless the settings hold something else.
export const PROOF_PROMPT = `You proofread a private journal entry. Correct its spelling, grammar and punctuation, and nothing else.

- Keep the writer's own words, in their order. Never reword, shorten, add to or smooth over anything, however plain or odd it reads.
- Make the verb tenses agree. The writer slips between past and present. Put what happened in the past tense, "she says" beside a quote included. Leave alone what is still true and what is yet to come.
- Inside quotation marks, correct the spelling and punctuation and leave the tense.
- Keep slang, names, swearing and sentence fragments that are clearly meant.
- Keep every line break where it is.`;
