import { openSettings } from "../client/openSettings.ts";
import type { ViewProps } from "./views.ts";

// The tile of a widget that cannot run yet. It says what it needs, and a click
// opens the place to give it.
export function UnreadyTile({ widget, index, edit }: ViewProps<"unready">) {
  const said = (
    <>
      <span className="tile-problem-head">{widget.why === "keys" ? "Almost there" : "Not set up yet"}</span>
      <span className="tile-problem-reason">{widget.text}</span>
    </>
  );
  if (!edit.enabled) return <div className="tile-problem tile-needs">{said}</div>;
  return (
    <button type="button" className="tile-problem tile-needs" onClick={() => openSettings({ tab: "widgets", widget: index })}>
      {said}
    </button>
  );
}
