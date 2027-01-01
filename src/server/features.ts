import { SIGNED_OUT } from "../shared/proof.ts";
import { MIN_CODE_LENGTH } from "./edit-gate.ts";
import { REPO } from "./faults.ts";
import { Proofreader, runner } from "./proofread.ts";

// Keys that belong to a part of Marquee rather than to a widget, whose own
// provider lists them. Add one here for a feature that takes a credential: the
// app then asks for it once after the update that brings it.

export type Feature = {
  id: string;
  // The name in .env.
  env: string;
  label: string;
  // What Marquee does with it.
  used: string;
  from: string;
  link?: string;
  // Tries a value out, and says what is wrong with it.
  check?: (value: string, env: Record<string, string | undefined>) => Promise<string | null>;
};

export const features: readonly Feature[] = [
  {
    id: "claude",
    env: "CLAUDE_CODE_OAUTH_TOKEN",
    label: "Claude Code token",
    used: "Corrects the spelling and grammar of your journal pages, on your Claude subscription",
    from: "Run claude setup-token in a terminal and paste the token it prints. It lasts longer than signing in with claude auth login, which Marquee uses when there is no token or it has stopped working.",
    check: async (value, env) => {
      try {
        await new Proofreader(runner({ ...env, CLAUDE_CODE_OAUTH_TOKEN: value })).read("This is a short test.");
        return null;
      } catch (error) {
        if (!(error instanceof Error)) return "Claude Code did not answer";
        return error.message === SIGNED_OUT ? "Claude turned that token down. Copy all of it: a terminal can break it over two lines" : error.message;
      }
    },
  },
  {
    id: "edit-code",
    env: "MARQUEE_EDIT_CODE",
    label: "Edit code",
    used: "Lets a phone or another computer change the wall. The Windows app on this PC never asks for it",
    from: `Make one up, ${MIN_CODE_LENGTH} characters or more. Each device enters it once, and a new code signs them all out. The Windows app opens to other devices only with HOST=0.0.0.0 in .env.`,
    check: async (value) => (value.length < MIN_CODE_LENGTH ? `Use ${MIN_CODE_LENGTH} characters or more, or it is easy to guess` : null),
  },
  {
    id: "reports",
    env: "MARQUEE_REPORT_TOKEN",
    label: "Error reports",
    used: "Files an issue on Marquee's GitHub repository when its own code fails, for whoever maintains it. The issue is public and holds the type of error, the line of code, the version and a count. Nothing from your wall goes with it",
    from: "Only Marquee's maintainer can make one, so leave this empty otherwise. Make a fine-grained token for the Marquee repository alone, with read and write access to Issues.",
    link: "https://github.com/settings/personal-access-tokens/new",
    check: async (value) => {
      const response = await fetch(`https://api.github.com/repos/${REPO}`, { headers: { authorization: `Bearer ${value}`, "user-agent": "marquee" }, signal: AbortSignal.timeout(10_000) }).catch(() => null);
      if (!response) return "Could not reach GitHub";
      if (response.status === 401) return "GitHub turned that token down";
      return response.ok ? null : `GitHub answered ${response.status}`;
    },
  },
];

// Settings .env may also hold, which the app leaves to the file: they need a
// restart, or name a program to run, which no web page should choose.
export const SETTINGS = ["PORT", "HOST", "MARQUEE_CONFIG", "MARQUEE_HOME", "MARQUEE_EDIT_OPEN", "MARQUEE_EDIT_LOCAL", "MARQUEE_API_PORT", "MARQUEE_DAYONE", "MARQUEE_CLAUDE", "MARQUEE_DESKTOP", "MARQUEE_UPDATE_URL", "CLAUDE_CONFIG_DIR", "CLAUDE_CODE_GIT_BASH_PATH", "DAYONE_CONFIG_DIR"];
