// Which errors are Marquee's own, and what may be said of one. Both halves use
// it: src/client/faults.ts reports, src/server/faults.ts groups and files.

// How Marquee came by an error, and what it meant for the wall.
export const EFFECT = {
  tile: "A tile could not be drawn",
  page: "The whole page failed, and loaded again",
  script: "An error nothing caught; the page stayed up",
  check: "A widget's check hit an error in Marquee's own code",
  rule: "A widget's rule threw, and a plain answer stood in",
  route: "The server answered 500",
  engine: "The engine stopped, and started again",
  promise: "A failure in the engine that nothing caught; it kept running",
  window: "The window's page crashed or hung, and loaded again",
} as const;
export type FaultKind = keyof typeof EFFECT;

// The kinds a page may send. The rest are the server's and the desktop app's.
export const PAGE_KINDS = ["tile", "page", "script"] as const;

export type FaultReport = { kind: (typeof PAGE_KINDS)[number]; place: string; name: string; message: string; stack: string };

// Names a page may put on an error. Any other reads as Error.
const NAMES = new Set(["Error", "TypeError", "RangeError", "ReferenceError", "SyntaxError", "URIError", "AggregateError", "InvalidStateError", "QuotaExceededError", "SecurityError", "NotSupportedError", "DataCloneError", "NotFoundError", "OperationError"]);
export const knownName = (name: string): string => (NAMES.has(name) ? name : "Error");

// The network, a closed page, or the browser's own rules.
const NOT_OURS_NAMES = new Set(["AbortError", "TimeoutError", "NotAllowedError", "NetworkError"]);
const NOT_OURS = /^script error\.?$|resizeobserver loop|failed to fetch|load failed|networkerror|dynamically imported module/i;
const OUR_FRAME = /\/(?:assets\/[\w.-]+\.js|src\/[\w./-]+\.tsx?)/;

// Whether a page should report this. `caught` is one a boundary was handed.
// One off `window` must name a file of ours, since extensions raise theirs there.
export function worthReporting({ name, message, stack }: { name: string; message: string; stack: string }, caught: boolean): boolean {
  if (NOT_OURS_NAMES.has(name) || NOT_OURS.test(message.trim()) || /-extension:/.test(stack)) return false;
  return caught || OUR_FRAME.test(stack);
}

// Whether a widget's failed check is a slip in the code. A service that is
// down, slow, signed out or answering in HTML is not: those carry a code or a
// cause, or are thrown as a plain Error with words for the tile.
export function isSlip(error: unknown): error is Error {
  if (!(error instanceof TypeError || error instanceof ReferenceError || error instanceof RangeError)) return false;
  return !("code" in error) && error.cause === undefined && !/^(fetch failed|terminated)$/.test(error.message);
}

// What a message says without what it quotes: a query may hold a key, and
// JSON.parse prints the text it choked on.
export function cleanMessage(message: string): string {
  return message
    .replace(/"[\s\S]*" is not valid JSON/, "(text) is not valid JSON")
    .replace(/\b([a-z]+:\/\/)(?:[^\s/@]*@)?([^\s)?#]*)[?#]?[^\s)]*/gi, "$1$2")
    .slice(0, 500);
}

// The part of a message that stays the same between builds: no addresses,
// counts or minified names. React's numbered errors keep their number.
const WORDS = new Set(["a", "an", "as", "at", "be", "by", "if", "in", "is", "it", "no", "of", "on", "or", "to"]);
export const shapeOf = (message: string): string =>
  message
    .replace(/\b[a-z]+:\/\/\S+/gi, "URL")
    .replace(/(?<![#\w])\d+/g, "N")
    .replace(/(?<![\w$])[A-Za-z_$][\w$]?(?![\w$])/g, (word) => (word === "N" || WORDS.has(word) ? word : "_"))
    .replace(/\s+/g, " ")
    .trim();

// The lines of a stack that name a place, with no query after the file.
export const framesOf = (stack: string): string[] =>
  stack
    .split("\n")
    .map((line) => line.trim().replace(/\?[^:\s)]*/g, ""))
    .filter((line) => /:\d+:\d+\)?$/.test(line))
    .slice(0, 15);
