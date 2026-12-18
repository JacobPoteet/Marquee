import { parseEnv } from "node:util";
import { describe, expect, it } from "vitest";
import { syncEnv } from "./env-sync.ts";

describe("syncEnv", () => {
  it("adds and changes values, and keeps the target's comments, order and own names", () => {
    const { text, added, changed, extra } = syncEnv("A=new\nB=2\nC=3\n", "# Mine\nOTHER=x\nA=old\n# B=\n# End\n");
    expect(text).toBe("# Mine\nOTHER=x\nA=new\nB=2\n# End\nC=3\n");
    expect({ added, changed, extra }).toEqual({ added: ["B", "C"], changed: ["A"], extra: ["OTHER"] });
  });

  it("leaves each copy its own address and edit gate, and shares the edit code", () => {
    const { text, kept, added } = syncEnv("PORT=3000\nHOST=0.0.0.0\nMARQUEE_EDIT_OPEN=1\nMARQUEE_HOME=x\nMARQUEE_EDIT_CODE=c\n", "# PORT=3000\n");
    expect(text).toBe("# PORT=3000\nMARQUEE_EDIT_CODE=c\n");
    expect(kept).toEqual(["HOST", "MARQUEE_EDIT_OPEN", "MARQUEE_HOME", "PORT"]);
    expect(added).toEqual(["MARQUEE_EDIT_CODE"]);
  });

  it("never blanks a key, and changes nothing when they match", () => {
    const to = "A=1\r\nB=2\r\n";
    expect(syncEnv("A=\nB=2\n", to)).toMatchObject({ text: to, added: [], changed: [] });
  });

  it("carries awkward values over exactly", () => {
    for (const value of ["p#ss word", "it's", 'say "hi"', "a$b\\n", "abc=="]) {
      const quote = value.includes("'") ? '"' : "'";
      const { text } = syncEnv(`KEY=${quote}${value}${quote}\n`, "Z=1\r\nKEY=old\r\n");
      expect(parseEnv(text)).toEqual({ Z: "1", KEY: value });
    }
  });

  it("stops rather than break a value that spans lines", () => {
    expect(() => syncEnv("KEY='new'\n", "KEY='one\nTWO=2'\n")).toThrow(/KEY|TWO/);
  });

  it("replaces the line that wins when a name is set twice", () => {
    expect(parseEnv(syncEnv("A=3\n", "A=1\nA=2\n").text)).toEqual({ A: "3" });
  });
});
