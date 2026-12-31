import { useState } from "react";
import { SIGNED_OUT } from "../../shared/proof.ts";

const OPENED = "Sign in from the terminal that opened. If there is none, run claude auth login in one";

// Why Claude could not check a page. Signed out is the one that can be put
// right from here: the button opens a terminal on this PC, already signing in.
// What comes of the press takes the place of the words, which it answers.
export function Trouble({ words }: { words: string }) {
  const [pressed, setPressed] = useState<string | null>(null);
  const said = words.replace(/\.$/, "");
  const signIn = async () => {
    try {
      const response = await fetch("/api/journal/signin", { method: "POST" });
      setPressed(response.ok ? OPENED : ((await response.json()) as { error: string }).error);
    } catch {
      setPressed("Marquee is not answering");
    }
  };
  if (!said.endsWith(SIGNED_OUT)) return <>{said}.</>;
  return (
    <>
      {pressed ?? said}.{" "}
      <button type="button" className="dp-inline" title="Opens a terminal and runs claude auth login" onClick={() => void signIn()}>
        {pressed === OPENED ? "Open it again" : "Sign in"}
      </button>
      .
    </>
  );
}
