import http from "node:http";
import https from "node:https";
import net from "node:net";

// One up/down check. An HTTP service counts as up when it answers with any
// status below 500: an app that asks for a login is still running. TLS
// certificates are not verified, since homelab apps often use self-signed
// ones and the check reads only the status code. A TCP check counts as up
// when the port accepts a connection.

export type CheckResult = { up: true; ms: number } | { up: false; reason: string };

export function checkService(target: string, signal: AbortSignal, timeoutMs = 5000): Promise<CheckResult> {
  return /^https?:\/\//i.test(target) ? checkHttp(target, signal, timeoutMs) : checkTcp(target, signal, timeoutMs);
}

function checkHttp(target: string, signal: AbortSignal, timeoutMs: number): Promise<CheckResult> {
  const started = performance.now();
  const url = new URL(target);
  const client = url.protocol === "https:" ? https : http;
  return new Promise((resolve) => {
    const request = client.request(url, {
      method: "GET",
      signal,
      timeout: timeoutMs,
      rejectUnauthorized: false,
      headers: { "user-agent": "Marquee status check", accept: "*/*" },
    });
    request.on("response", (response) => {
      response.resume();
      request.destroy();
      const status = response.statusCode ?? 0;
      resolve(status < 500 ? { up: true, ms: Math.round(performance.now() - started) } : { up: false, reason: `Answered ${status}` });
    });
    request.on("timeout", () => {
      request.destroy();
      resolve({ up: false, reason: "No answer" });
    });
    request.on("error", (error) => resolve({ up: false, reason: describe(error) }));
    request.end();
  });
}

function checkTcp(target: string, signal: AbortSignal, timeoutMs: number): Promise<CheckResult> {
  const started = performance.now();
  const split = target.lastIndexOf(":");
  const host = target.slice(0, split).replace(/^\[|\]$/g, "");
  const port = Number(target.slice(split + 1));
  return new Promise((resolve) => {
    const socket = net.connect({ host, port, signal });
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => {
      socket.destroy();
      resolve({ up: true, ms: Math.round(performance.now() - started) });
    });
    socket.once("timeout", () => {
      socket.destroy();
      resolve({ up: false, reason: "No answer" });
    });
    socket.once("error", (error) => resolve({ up: false, reason: describe(error) }));
  });
}

function describe(error: Error & { code?: string }): string {
  switch (error.code) {
    case "ECONNREFUSED":
      return "Refused the connection";
    case "ENOTFOUND":
    case "EAI_AGAIN":
      return "Name not found";
    case "EHOSTUNREACH":
    case "ENETUNREACH":
      return "Host unreachable";
    case "ECONNRESET":
      return "Connection dropped";
    case "ABORT_ERR":
      return "No answer";
    default:
      return error.message || "Check failed";
  }
}
