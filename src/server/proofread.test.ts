import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PROOF_PROMPT } from "../shared/proof.ts";
import { features } from "./features.ts";
import { terminalLine } from "./program.ts";
import { envFor, findClaude, mend, Proofreader, quotesIn, runner, signer, tokenOrSignIn } from "./proofread.ts";

const fixes = (typed: string, answered: string) => mend(typed, answered)?.changes.map(({ from, to }) => [from, to]);

describe("mend", () => {
  it("takes corrections word by word, and says where each one was", () => {
    const typed = "I go to the kitchen, the cofee was cold.\n\nTheir late.  gonna rest";
    const mended = mend(typed, "I went to the kitchen; the coffee was cold.\n\nThey're late. gonna rest.")!;
    expect(mended.text).toBe("I went to the kitchen; the coffee was cold.\n\nThey're late.  gonna rest.");
    expect(mended.changes.map(({ from, to }) => [from, to])).toEqual([["go", "went"], ["kitchen,", "kitchen;"], ["cofee", "coffee"], ["Their", "They're"], ["rest", "rest."]]);
    for (const { at, from } of mended.changes) expect(typed.slice(at, at + from.length)).toBe(from);
  });

  it("splits, joins, adds and drops a word", () => {
    expect(fixes("I like it alot now", "I like it a lot now")).toEqual([["alot", "a lot"]]);
    expect(fixes("went in to town", "went into town")).toEqual([["in to", "into"]]);
    expect(fixes("I went the shop", "I went to the shop")).toEqual([["went", "went to"]]);
    expect(fixes("saw the the dog", "saw the dog")).toEqual([["the the", "the"]]);
    expect(fixes("been a while\nso", "It's been a while\nso")).toEqual([["been", "It's been"]]);
    expect(mend("saw the the dog", "saw the dog")!.text).toBe("saw the dog");
  });

  it("leaves a rewritten sentence, a greeting and a sign-off out, and keeps the rest", () => {
    const typed = "We walked down by the river and it was very nice out there. Home by six. Teh fog lifted late.";
    expect(mend(typed, "Our riverside stroll proved thoroughly delightful from beginning until end. Home by six. The fog lifted late.")!.text).toBe(typed.replace("Teh", "The"));
    expect(mend("Up late. Teh fog lifted.", "Here is the corrected entry: Up late. The fog lifted.")!.text).toBe("Up late. The fog lifted.");
    expect(mend("Teh fog lifted late today.", "The fog lifted late today. Let me know if I can help more!")!.text).toBe("The fog lifted late today.");
  });

  it("keeps the line breaks as typed, whatever the answer did with them", () => {
    expect(mend("One line\ntwo lins\n\nthree\n", "One line two lines\nthree")!.text).toBe("One line\ntwo lines\n\nthree\n");
    expect(mend("One lin\r\ntwo", "One line\ntwo")!.text).toBe("One line\r\ntwo");
  });

  it("does not count curled quotes as a correction", () => {
    expect(mend("It's \"fine\"...", "It’s “fine”…")).toEqual({ text: "It's \"fine\"...", changes: [] });
  });

  it("turns down an answer that is something else", () => {
    const typed = Array.from({ length: 60 }, (_, at) => `word${at}`).join(" ");
    expect(mend(typed, Array.from({ length: 60 }, (_, at) => `other${at}`).join(" "))).toBeNull();
  });

  it("takes a long page in its stride", () => {
    const typed = Array.from({ length: 20_000 }, (_, at) => (at % 200 === 0 ? "teh" : `w${at % 97}`)).join(" ");
    const mended = mend(typed, typed.replaceAll("teh", "the"))!;
    expect(mended.changes).toHaveLength(100);
    expect(mended.text).toBe(typed.replaceAll("teh", "the"));
  });
});

describe("the proofreader", () => {
  type Asked = { args: string[]; input: string; keys: string[] };
  const pretendIn = (env: NodeJS.ProcessEnv, pretend: object) => writeFileSync(join(env.CLAUDE_CONFIG_DIR!, "fake-claude.json"), JSON.stringify(pretend));
  const askedIn = (env: NodeJS.ProcessEnv) => JSON.parse(readFileSync(join(env.CLAUDE_CONFIG_DIR!, "fake-claude-asked.json"), "utf8")) as Asked;
  const keysAsked = (env: NodeJS.ProcessEnv) => askedIn(env).keys;

  function fakeEnv(pretend: object): NodeJS.ProcessEnv {
    const env = { ...process.env, MARQUEE_CLAUDE: join(import.meta.dirname, "fake-claude.ts"), CLAUDE_CONFIG_DIR: mkdtempSync(join(tmpdir(), "marquee-proof-")), ANTHROPIC_API_KEY: "secret" };
    pretendIn(env, pretend);
    return env;
  }

  function setup(pretend: object = {}) {
    const env = fakeEnv(pretend);
    return { proofreader: new Proofreader(runner(env)), asked: () => askedIn(env) };
  }

  it("corrects a page, with the words nowhere but stdin and no key or transcript", async () => {
    const { proofreader, asked } = setup();
    expect((await proofreader.read("The cofee is already cold.")).text).toBe("The coffee was already cold.");
    const { args, input, keys } = asked();
    expect(input).toContain("The cofee is already cold.");
    expect(args.join(" ")).not.toContain("cofee");
    expect(args).toContain("--no-session-persistence");
    expect(args[args.indexOf("--tools") + 1]).toBe("");
    expect(args.at(-1)).toContain(PROOF_PROMPT);
    expect(keys).not.toContain("ANTHROPIC_API_KEY");
    await proofreader.read("Fine.", "Only fix commas.");
    expect(asked().args.at(-1)).toMatch(/^Only fix commas\.\n\nThe entry comes between/);
  });

  it("neither sends nor changes what the page quotes from the passage", async () => {
    const { proofreader, asked } = setup();
    const passage = "The Long Road\nHe go to the hills,\nand teh wind is already high. Their going home, all of them.";
    const page = "I like “he go to the hills,\n\nand teh wind is already high”. Teh cofee helped.\nThen: Their going home, all of them. I go to the shop alot.";
    const { text, changes } = await proofreader.read(page, undefined, passage);
    expect(text).toBe("I like “he go to the hills,\n\nand teh wind is already high”. Teh coffee helped.\nThen: Their going home, all of them. I went to the shop a lot.");
    for (const { at, from } of changes) expect(page.slice(at, at + from.length)).toBe(from);
    expect(changes).toHaveLength(3);
    expect(asked().input).toBe("<entry>\nI like “⟦1⟧”. Teh cofee helped.\nThen: ⟦2⟧. I go to the shop alot.\n</entry>\n");
    expect(asked().args.at(-1)).toContain("⟦1⟧ stands for a quotation");
  });

  it("knows a short quotation by its marks, and a few common words are nobody's", () => {
    const passage = "The wind is already high. Teh end.";
    const left = (page: string) => quotesIn(page, passage).map(({ at, end }) => page.slice(at, end));
    expect(left("He says “teh end.” and \"is already\", but \"is over\" is mine.")).toEqual(["teh end", "is already"]);
    expect(left("The bus is already late.")).toEqual([]);
    expect(left("“The wind is already high.”")).toEqual(["The wind is already high"]);
    expect(quotesIn("“Teh end”", "")).toEqual([]);
  });

  it("puts a quotation back whatever the answer did to its mark, and asks nothing about a page that is only one", async () => {
    const passage = "and teh wind is already high";
    const lost = setup({ says: "It says so. The coffee helped." }).proofreader;
    expect((await lost.read(`It says ${passage} so. The cofee helped.`, undefined, passage)).text).toBe(`It says ${passage} so. The coffee helped.`);
    const never = new Proofreader(async () => Promise.reject(new Error("asked")));
    expect(await never.read(`“${passage}.”`, undefined, passage)).toEqual({ text: `“${passage}.”`, changes: [] });
  });

  it("says what is wrong", async () => {
    const out = setup({ signedOut: true }).proofreader;
    await expect(out.read("Hello")).rejects.toThrow("signed out");
    expect(await out.problem()).toContain("signed out");
    expect(await setup().proofreader.problem()).toBeNull();
    const missing = new Proofreader(runner({ PATH: "" }));
    await expect(missing.read("Hello")).rejects.toThrow("not on this PC");
    expect(await missing.problem()).toContain("not on this PC");
    const slow = new Proofreader(async () => ({ error: Object.assign(new Error("x"), { killed: true }), stdout: "", stderr: "" }));
    await expect(slow.read("Hello")).rejects.toThrow("too long");
  });

  it("signs in with a terminal of its own, and says what to do when it cannot", async () => {
    const env = { MARQUEE_CLAUDE: "C:\\Users\\a b\\claude.exe", GITHUB_TOKEN: "secret", ANTHROPIC_API_KEY: "secret" };
    const asked: unknown[] = [];
    await signer(env, async (...all) => asked.push(all) > 0)();
    expect(asked).toEqual([["Sign in to Claude", env.MARQUEE_CLAUDE, ["auth", "login"], {}]]);
    expect(terminalLine("Sign in to Claude", env.MARQUEE_CLAUDE, ["auth", "login"])).toBe('/d /s /c "start "Sign in to Claude" cmd /d /s /k ""C:\\Users\\a b\\claude.exe" "auth" "login"""');
    await expect(signer(env, async () => false)()).rejects.toThrow("Run claude auth login");
    await expect(signer({ PATH: "" }, async () => true)()).rejects.toThrow("not on this PC");
    // A token under Setup neither stops the terminal opening nor goes into it.
    await signer({ ...env, CLAUDE_CODE_OAUTH_TOKEN: "old" }, async (...all) => asked.push(all) > 0)();
    expect(asked[1]).toEqual(asked[0]);
  });

  it("uses this PC's sign-in when the token under Setup is turned down, and asks with that token once", async () => {
    const env: NodeJS.ProcessEnv = { ...fakeEnv({ deadToken: "dead" }), CLAUDE_CODE_OAUTH_TOKEN: "dead" };
    const proofreader = new Proofreader(tokenOrSignIn(env));
    expect((await proofreader.read("The cofee")).text).toBe("The coffee");
    expect(keysAsked(env)).not.toContain("CLAUDE_CODE_OAUTH_TOKEN");
    // The stand-in now takes any token, so one that reached it would show.
    pretendIn(env, {});
    await proofreader.read("The cofee");
    expect(keysAsked(env)).not.toContain("CLAUDE_CODE_OAUTH_TOKEN");
    env.CLAUDE_CODE_OAUTH_TOKEN = "fresh";
    await proofreader.read("The cofee");
    expect(keysAsked(env)).toContain("CLAUDE_CODE_OAUTH_TOKEN");
  });

  it("is signed out when neither the token nor the sign-in works, and a working token needs no sign-in", async () => {
    const env = { ...fakeEnv({ deadToken: "dead", signedOut: true }), CLAUDE_CODE_OAUTH_TOKEN: "dead" };
    await expect(new Proofreader(tokenOrSignIn(env)).read("The cofee")).rejects.toThrow("signed out");
    expect((await new Proofreader(tokenOrSignIn({ ...env, CLAUDE_CODE_OAUTH_TOKEN: "good" })).read("The cofee")).text).toBe("The coffee");
  });

  it("tests a token on its own, so one that is turned down is not saved on the strength of the sign-in", async () => {
    const check = features.find((feature) => feature.id === "claude")!.check!;
    const env = fakeEnv({ deadToken: "dead" });
    expect(await check("dead", env)).toContain("turned that token down");
    expect(await check("good", env)).toBeNull();
  });

  it("finds Claude Code where its installers put it, even when the PATH lacks it", () => {
    const exe = "C:\\Users\\me\\.local\\bin\\claude.exe";
    expect(findClaude({ Path: "C:\\Windows", USERPROFILE: "C:\\Users\\me" }, "win32", (path) => path === exe)).toBe(exe);
    expect(findClaude({ PATH: "/usr/bin", HOME: "/home/me" }, "linux", (path) => path === "/home/me/.local/bin/claude")).toBe("/home/me/.local/bin/claude");
    expect(findClaude({ PATH: "/usr/bin" }, "linux", () => false)).toBeNull();
  });

  it("is told none of Marquee's keys", () => {
    expect(envFor({ Path: "x", GITHUB_TOKEN: "secret", ANTHROPIC_API_KEY: "secret", CLAUDECODE: "1", CLAUDE_CODE_OAUTH_TOKEN: "t" })).toEqual({ Path: "x", CLAUDE_CODE_OAUTH_TOKEN: "t" });
  });
});
