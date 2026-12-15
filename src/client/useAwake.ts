import { useEffect } from "react";

// How long the controls stay after the pointer stops moving.
export const AWAKE_MS = 4000;

// The wall's controls (Next background, + Add, Edit, the search hint) carry
// the `near` class and show only while someone is at the screen: the pointer
// moved or pressed within the last few seconds. Nobody touching the wall sees
// data alone. A control with keyboard focus shows whatever the pointer does.
// One listener for the page sets `data-awake` on the root, and CSS does the rest.
export function useAwake(): void {
  useEffect(() => {
    const root = document.documentElement;
    let idle: ReturnType<typeof setTimeout> | undefined;
    const wake = () => {
      root.dataset.awake = "";
      clearTimeout(idle);
      idle = setTimeout(() => delete root.dataset.awake, AWAKE_MS);
    };
    window.addEventListener("pointermove", wake);
    window.addEventListener("pointerdown", wake);
    return () => {
      window.removeEventListener("pointermove", wake);
      window.removeEventListener("pointerdown", wake);
      clearTimeout(idle);
      delete root.dataset.awake;
    };
  }, []);
}
