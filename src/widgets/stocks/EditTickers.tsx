import { useRef, useState, type FormEvent } from "react";
import type { StockOp } from "../../client/useEdit.ts";
import { Sheet } from "../EditSheet.tsx";

// The tracked symbols as a list: drag one to reorder, × to drop one, and a
// field at the bottom to add another. Every change lands in dashboard.yaml.

export type Tracked = { symbol: string; label?: string; name?: string };

type Props = {
  tracked: Tracked[];
  send: (op: StockOp) => Promise<string | null>;
  onClose: () => void;
};

export function EditTickers({ tracked, send, onClose }: Props) {
  const [dragging, setDragging] = useState<string | null>(null);
  // The symbol being dragged, read by the drop that follows the drag at once.
  const dragged = useRef<string | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (op: StockOp) => {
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
    <Sheet label="Edit tracked tickers" onClose={onClose}>
      <div className="sheet-body">
        <h2 className="sheet-title">Tracked tickers</h2>
        <p className="sheet-text">Drag to reorder. Symbols are written the way Yahoo Finance writes them: AAPL, ^GSPC, BTC-USD.</p>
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
            placeholder="Add a symbol, such as QTUP"
            aria-label="Symbol to add"
            autoCapitalize="characters"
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
