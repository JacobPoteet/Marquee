import http from "node:http";
import https from "node:https";

// What providers share for calling a service: where a path sits under the
// address in the config, a request that may allow a self-signed certificate,
// and words for a call that failed.

// A path under the address someone wrote, with or without its last slash.
export const under = (base: string, path: string): URL => new URL(path, base.endsWith("/") ? base : `${base}/`);

export type Answer = { status: number; reason: string; type: string; body: Buffer };

// node:https rather than fetch, so a self-signed certificate can be allowed
// for this one request without turning checks off for the whole process.
export function request(url: URL, { method = "GET", headers = {}, body, verify, signal }: { method?: "GET" | "POST"; headers?: Record<string, string>; body?: string; verify: boolean; signal: AbortSignal }): Promise<Answer> {
  const client = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const failed = (error: Error & { code?: string }) => {
      const untrusted = UNTRUSTED[error.code ?? ""];
      reject(untrusted ? new Error(`${untrusted}; set verify_tls: false`) : error);
    };
    const asked = client.request(
      url,
      { method, signal, rejectUnauthorized: verify, headers: { ...headers, ...(body === undefined ? {} : { "content-length": String(Buffer.byteLength(body)) }) } },
      (response) => {
        // The line dropped part way through the answer.
        response.on("error", failed);
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => resolve({ status: response.statusCode ?? 0, reason: response.statusMessage ?? "", type: response.headers["content-type"] ?? "", body: Buffer.concat(chunks) }));
      },
    );
    asked.on("error", failed);
    asked.end(body);
  });
}

// The JSON in an answer, or a plain word for what came instead.
export function json<T>(answer: Answer): T {
  try {
    return JSON.parse(answer.body.toString("utf8")) as T;
  } catch {
    throw new Error("Answered with something other than JSON");
  }
}

// Runs one login at a time, for the calls of a check that all find they need
// one.
export function once<T>(memory: Map<string, unknown>, key: string, work: () => Promise<T>): Promise<T> {
  const pending = memory.get(key) as Promise<T> | undefined;
  if (pending) return pending;
  const run = work().finally(() => memory.delete(key));
  memory.set(key, run);
  return run;
}

// Why a call failed, in words for a tile.
export function describe(error: unknown, signal?: AbortSignal): string {
  if (signal?.aborted && signal.reason instanceof DOMException && signal.reason.name === "TimeoutError") return "No answer in time";
  if (!(error instanceof Error) || !error.message) return "The request failed";
  // Node's fetch says only "fetch failed" and keeps the socket's reason in
  // `cause`, so a tile would show "fetch failed". Name the reason instead.
  const code = socketCode(error);
  if (code) return SOCKET[code] ?? (code in UNTRUSTED ? "Its certificate is not trusted" : `Can't reach it (${code})`);
  if (error.message === "fetch failed") return "Can't reach it";
  return error.message;
}

// The socket errors an unreachable service gives.
const SOCKET: Record<string, string> = {
  ECONNREFUSED: "Refused the connection",
  ECONNRESET: "Dropped the connection",
  ENOTFOUND: "Name not found",
  EAI_AGAIN: "Name not found",
  EHOSTUNREACH: "Can't reach its address",
  ENETUNREACH: "Can't reach its address",
  ETIMEDOUT: "No answer in time",
  UND_ERR_CONNECT_TIMEOUT: "No answer in time",
  CERT_HAS_EXPIRED: "Its certificate has expired",
  DEPTH_ZERO_SELF_SIGNED_CERT: "Its certificate is self-signed",
  SELF_SIGNED_CERT_IN_CHAIN: "Its certificate is self-signed",
};

// Certificates `verify_tls: false` lets through.
const UNTRUSTED: Record<string, string> = {
  DEPTH_ZERO_SELF_SIGNED_CERT: "Self-signed certificate",
  SELF_SIGNED_CERT_IN_CHAIN: "Self-signed certificate",
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: "Certificate not trusted",
};

function socketCode(error: Error): string | undefined {
  for (let at: unknown = error; at instanceof Error; at = at.cause) {
    const code = (at as Error & { code?: unknown }).code;
    if (typeof code === "string" && (code in SOCKET || code in UNTRUSTED || code.startsWith("E"))) return code;
  }
  return undefined;
}
