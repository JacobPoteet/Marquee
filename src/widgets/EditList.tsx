import { useRef, useState, type FormEvent } from "react";
import { Sheet } from "./EditSheet.tsx";

// A widget's tracked things as a list, such as stock symbols or teams: drag
// one to reorder, × to drop one, and a field at the bottom to add another.
// Every change lands in dashboard.yaml.

// `symbol` is what the config writes, such as AAPL or nfl/PIT.
export type Tracked = { symbol: string; label?: string; name?: string };
export type ListOp = { op: "add"; symbol: string; index?: number } | { op: "remove"; symbol: string } | { op: "move"; symbol: string; index: number };

type Props = {
  tracked: Tracked[];
  send: (op: ListOp) => Promise<string | null>;
  onClose: () => void;
  // The sheet's heading, the line under it and the add field's placeholder.
  title: string;
  text: string;
  placeholder: string;
  // "ticker" or "team", for the labels a screen reader reads.
  noun: string;
  // Upper-case what you type, as symbols are.
  upper?: boolean;
};

export function EditList({ tracked, send, onClose, title, text: help, placeholder, noun, upper = false }: Props) {
  const [dragging, setDragging] = useState<string | null>(null);
  // The symbol being dragged, read by the drop that follows the drag at once.
  const dragged = useRef<string | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (op: ListOp) => {
    setBusy(true);
    const problem = await send(op);
    setBusy(false);
    setError(problem);
    return problem;
  };

  // Dropping on a row puts the symbol before it; on the empty space, last.
  const drop = (target: number) => {
    const symbol = dragged.current;
    dragged.current = null;
    setDragging(null);
    setOver(null);
    const from = tracked.findIndex((row) => row.symbol === symbol);
    if (!symbol || from < 0) return;
    const at = from < target ? target - 1 : target;
    if (at !== from) void run({ op: "move", symbol, index: at });
  };

  const add = async (event: FormEvent) => {
    event.preventDefault();
    const symbol = text.trim();
    if (!symbol) return;
    if (!(await run({ op: "add", symbol }))) setText("");
  };

  return (
    <Sheet label={`Edit ${title.toLowerCase()}`} onClose={onClose}>
      <div className="sheet-body">
        <h2 className="sheet-title">{title}</h2>
        <p className="sheet-text">{help}</p>
        <ul
          className="ticker-list"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            if (event.target === event.currentTarget) drop(tracked.length);
          }}
        >
          {tracked.map((row, i) => (
            <li
              key={row.symbol}
              className={`ticker-row${dragging === row.symbol ? " is-dragging" : ""}${over === i && dragging !== row.symbol ? " is-over" : ""}`}
              draggable
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", row.symbol);
                dragged.current = row.symbol;
                setDragging(row.symbol);
              }}
              onDragEnd={() => {
                dragged.current = null;
                setDragging(null);
                setOver(null);
              }}
              onDragOver={(event) => {
                event.preventDefault();
                setOver(i);
              }}
              onDrop={(event) => {
                event.preventDefault();
                event.stopPropagation();
                drop(i);
              }}
            >
              <span className="bookmark-handle" aria-hidden="true">
                ⋮⋮
              </span>
              <span className="ticker-symbol">{row.label ?? row.symbol}</span>
              <span className="ticker-name">{row.name ?? ""}</span>
              <button type="button" className="bookmark-remove" disabled={tracked.length === 1} onClick={() => void run({ op: "remove", symbol: row.symbol })} aria-label={`Stop tracking ${row.label ?? row.symbol}`}>
                ×
              </button>
            </li>
          ))}
        </ul>
        <form className="ticker-add" onSubmit={add}>
          <input
            className="field"
            value={text}
            placeholder={placeholder}
            aria-label={`${noun.charAt(0).toUpperCase()}${noun.slice(1)} to add`}
            autoCapitalize={upper ? "characters" : "off"}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setText(event.target.value)}
          />
          <button type="submit" className="pill pill-dark" disabled={busy || !text.trim()}>
            Add
          </button>
        </form>
        {error && <p className="sheet-error">{error}</p>}
        <div className="sheet-actions">
          <button type="button" className="pill pill-dark" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </Sheet>
  );
}
