import { describe, expect, it } from "vitest";
import { describe as describeError, json, once, request, under } from "./net.ts";

describe("describe", () => {
  const live = new AbortController().signal;
  const failed = (code: string) => new TypeError("fetch failed", { cause: Object.assign(new Error(`connect ${code} 192.168.1.9:80`), { code }) });

  it("names the socket's reason behind Node's bare fetch failed", () => {
    expect(describeError(failed("ECONNREFUSED"), live)).toBe("Refused the connection");
    expect(describeError(failed("ENOTFOUND"), live)).toBe("Name not found");
    expect(describeError(failed("EHOSTUNREACH"), live)).toBe("Can't reach its address");
    expect(describeError(failed("EPIPE"), live)).toBe("Can't reach it (EPIPE)");
    expect(describeError(new TypeError("fetch failed"), live)).toBe("Can't reach it");
  });

  it("keeps a provider's own words", () => {
    expect(describeError(new Error("API key refused"), live)).toBe("API key refused");
    expect(describeError("nope", live)).toBe("The request failed");
  });
});

describe("calling a service", () => {
  it("puts a path under the address, with or without its last slash", () => {
    expect(under("http://nas.lan/ui", "api/stats").href).toBe("http://nas.lan/ui/api/stats");
    expect(under("http://nas.lan/ui/", "api/stats").href).toBe("http://nas.lan/ui/api/stats");
  });

  it("gives a service that is not there the same words as fetch does", async () => {
    const signal = new AbortController().signal;
    const error = await request(new URL("http://127.0.0.1:1/"), { verify: true, signal }).catch((reason: unknown) => reason);
    expect(describeError(error, signal)).toBe("Refused the connection");
  });

  it("says so when the answer is not JSON", () => {
    const answer = (body: string) => ({ status: 200, reason: "", type: "", body: Buffer.from(body) });
    expect(json(answer('{"a":1}'))).toEqual({ a: 1 });
    expect(() => json(answer("<html>"))).toThrow("Answered with something other than JSON");
  });

  it("shares one login between calls that need it at the same time, then starts a new one", async () => {
    const memory = new Map<string, unknown>();
    let logins = 0;
    const login = async () => ++logins;
    expect(await Promise.all([once(memory, "login", login), once(memory, "login", login)])).toEqual([1, 1]);
    expect(await once(memory, "login", login)).toBe(2);
    await expect(once(memory, "login", () => Promise.reject(new Error("refused")))).rejects.toThrow("refused");
    expect(memory.size).toBe(0);
  });
});
