import { useState } from "react";
import { SIGNED_OUT } from "../../shared/proof.ts";

// Why Claude could not check a page. Signed out is the one that can be put
// right from here: the button opens a terminal on this PC, already signing in.
export function Trouble({ words }: { words: string }) {
  const [problem, setProblem] = useState<string | null>(null);
  const said = words.replace(/\.$/, "");
  const signIn = async () => {
    try {
      const response = await fetch("/api/journal/signin", { method: "POST" });
      setProblem(response.ok ? null : ((await response.json()) as { error: string }).error);
    } catch {
      setProblem("Marquee is not answering");
    }
  };
  return (
    <>
      {said}.
      {said.endsWith(SIGNED_OUT) && (
        <>
          {" "}
          <button type="button" className="dp-inline" title="Opens a terminal and runs claude auth login" onClick={() => void signIn()}>
            Sign in
          </button>
          .
        </>
      )}
      {problem && ` ${problem}.`}
    </>
  );
}
