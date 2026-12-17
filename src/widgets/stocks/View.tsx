import { useSyncExternalStore, type ReactNode } from "react";
import type { EditorProps, ViewProps } from "../views.ts";
import { useCrawl } from "../useCrawl.ts";
import type { Mover, Quote, StocksData } from "./schema.ts";
import { ScrollText } from "../ScrollText.tsx";
import { age, useNow } from "../news/View.tsx";
import { Num } from "../Num.tsx";
import { motion } from "motion/react";
import { arrive, pressRow } from "../press.tsx";
import { useUnlock } from "../EditSheet.tsx";
import { EditList } from "../EditList.tsx";

const SESSION = { pre: "Pre-market", open: "Open", after: "After hours", closed: "Closed" } as const;

// Which tiles have their ticker editor open. It lives outside the views
// because a change reloads the tile, which shows "Loading" for a moment, and
// that must not close the sheet in the middle of editing.
const editors = new Set<number>();
const listeners = new Set<() => void>();
function setEditor(index: number, open: boolean): void {
  if (open) editors.add(index);
  else editors.delete(index);
  listeners.forEach((listener) => listener());
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

// "After hours" beside the tile's name, and an Edit button for the tracked
// symbols when an edit code is set. A ticker band has no room for either.
export function StocksAside({ widget, state, index, edit }: ViewProps<"stocks">) {
  const { gated, dialog } = useUnlock(edit);
  const data = state?.data as StocksData | undefined;
  const canEdit = edit.enabled && widget.view !== "ticker" && widget.view !== "crawl";
  if (!data?.session && !canEdit) return null;
  return (
    <span className="tile-aside">
      {data?.session && <span className={`stk-session stk-session-${data.session}`}>{SESSION[data.session]}</span>}
      {canEdit && (
        <span className="tile-actions near">
          <button type="button" className="pill" onClick={() => gated(() => setEditor(index, true))}>
            Edit
          </button>
        </span>
      )}
      {dialog}
    </span>
  );
}

// The ticker editor, drawn whatever the tile's state.
export function StocksEditor(props: ViewProps<"stocks">) {
  const open = useSyncExternalStore(subscribe, () => editors.has(props.index));
  if (!open) return null;
  return <StocksSymbols {...props} onClose={() => setEditor(props.index, false)} />;
}

// The ticker list, also opened from the widget menu for a tile not on the wall.
export function StocksSymbols({ widget, state, page, index, edit, onClose }: EditorProps<"stocks">) {
  const data = state?.data as StocksData | undefined;
  const names = new Map(data?.quotes.map((row) => [row.symbol, failed(row) ? undefined : row.name]));
  return (
    <EditList
      title="Tracked tickers"
      text="Drag to reorder. Symbols are written the way Yahoo Finance writes them: AAPL, ^GSPC, BTC-USD."
      placeholder="Add a symbol, such as QTUP"
      noun="symbol"
      upper
      tracked={widget.symbols.map(({ symbol, label }) => ({ symbol, ...(label ? { label } : {}), ...(names.get(symbol) ? { name: names.get(symbol) } : {}) }))}
      send={(op) => edit.sendStock(page, index, op)}
      onClose={onClose}
    />
  );
}

type Row = StocksData["quotes"][number];

// The symbol's quote page on Yahoo Finance, which is where its data comes from.
export const quotePage = (symbol: string) => `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}/`;
const failed = (row: Row): row is Extract<Row, { error: string }> => "error" in row;

export function Stocks({ widget, state }: ViewProps<"stocks">) {
  const data = state?.data as StocksData | undefined;
  const now = useNow(30_000);
  if (!data) return null;
  if (widget.view === "crawl" || widget.view === "ticker") return <Crawl quotes={data.quotes} />;
  if (widget.size === "small") return <Single row={data.quotes[0]!} />;
  // A story shows while it keeps the tile busy, or as its turn begins.
  const story = (state?.level || state?.spotlight) && data.story ? data.story : null;
  // The movers view, or the director showing the movers off in place of the
  // rows. A story it shows keeps the rows.
  if (widget.view === "movers" || (widget.movers && state?.spotlight && !story && data.movers)) {
    return <MoversView data={data} size={widget.size} />;
  }
  return (
    <>
      {story && (
        <motion.a key={story.published} {...arrive} whileTap={pressRow.whileTap} style={{ originY: 0 }} className="stk-story" href={story.link ?? quotePage(data.quotes[0]!.symbol)} rel="noreferrer">
          <span className="stk-story-head">
            <span className="stk-story-dot" aria-hidden="true" />
            Yahoo Finance, {age(story.published, now)}
          </span>
          <span className="stk-story-title">{story.title}</span>
        </motion.a>
      )}
      <ul className={`stk-rows stk-${widget.size}${story ? " is-compact" : ""}`}>
        {data.quotes.map((row) => (
          <li key={row.symbol}>
            <motion.a {...pressRow} className="stk-row" href={quotePage(row.symbol)} rel="noreferrer">
              <span className="stk-symbol" title={failed(row) ? row.symbol : row.name}>
                {row.label}
                {widget.size === "large" && !failed(row) && row.name !== row.label && <ScrollText className="stk-name">{row.name}</ScrollText>}
              </span>
              {failed(row) ? (
                <span className="stk-failed">{row.error}</span>
              ) : (
                <>
                  <Spark quote={row} />
                  <span className="stk-price"><Price value={row.price} /></span>
                  <span className={`stk-change ${tone(row.percent)}`} title={`${signed(row.change, price)} since the last close`}>
                    <span className="stk-day"><Dir value={row.percent} /><Percent value={row.percent} /></span>
                    {row.extended && <span className={`stk-extended ${tone(row.extended.percent)}`} title={`${price(row.extended.price)} outside regular hours`}>{signed(row.extended.percent, pct)}<span className="stk-ext-word"> {data.session === "pre" ? "pre-market" : "after hours"}</span></span>}
                  </span>
                </>
              )}
            </motion.a>
          </li>
        ))}
      </ul>
    </>
  );
}

// A small tile: the first symbol, large.
function Single({ row }: { row: Row }) {
  if (failed(row)) {
    return (
      <a className="stk-single" href={quotePage(row.symbol)} rel="noreferrer">
        <span className="stk-symbol">{row.label}</span>
        <span className="stk-failed">{row.error}</span>
      </a>
    );
  }
  return (
    <a className="stk-single" href={quotePage(row.symbol)} rel="noreferrer">
      <span className="stk-symbol" title={row.name}>{row.label}</span>
      <span className="stk-single-price"><Price value={row.price} /></span>
      <span className={`stk-change ${tone(row.percent)}`}><span className="stk-day"><Dir value={row.percent} /><Percent value={row.percent} /></span></span>
      <Spark quote={row} />
    </a>
  );
}

// A company's name without the endings that take room and say nothing:
// "Cloudflare, Inc." is Cloudflare, "Oracle Corporation" is Oracle.
export function company(name: string): string {
  let short = name.trim();
  for (;;) {
    const next = short.replace(/,?\s+(inc\.?|incorporated|corporation|corp\.?|company|co\.?|ltd\.?|limited|plc|holdings?|group|sa|s\.a\.|n\.v\.|ag|se)$/i, "").trim();
    if (next === short || next === "") return short;
    short = next;
  }
}

// The movers view: the first symbol across the top, then what is trending on
// Yahoo Finance and the day's biggest gainers and losers. A large tile lists
// all three; a wide or tall one has room for trending alone.
function MoversView({ data, size }: { data: StocksData; size: "wide" | "tall" | "large" }) {
  const first = data.quotes[0]!;
  const lists = data.movers
    ? [
        { title: "Trending", movers: data.movers.trending },
        { title: "Gainers", movers: data.movers.gainers },
        { title: "Losers", movers: data.movers.losers },
      ]
    : [];
  const shown = size === "large" ? lists : lists.slice(0, 1);
  return (
    <div className={`mv mv-${size}`}>
      {failed(first) ? (
        <a className="mv-hero" href={quotePage(first.symbol)} rel="noreferrer">
          <span className="stk-symbol">{first.label}</span>
          <span className="stk-failed">{first.error}</span>
        </a>
      ) : (
        <a className="mv-hero" href={quotePage(first.symbol)} rel="noreferrer">
          <span className="mv-hero-name">
            <span className="stk-symbol">{first.label}</span>
            {first.name !== first.label && <span className="mv-hero-sub">{first.name}</span>}
          </span>
          <span className="mv-hero-price"><Price value={first.price} /></span>
          <span className={`stk-change ${tone(first.percent)}`} title={`${signed(first.change, price)} since the last close`}>
            <span className="stk-day"><Dir value={first.percent} /><Percent value={first.percent} /></span>
          </span>
          <Spark quote={first} />
        </a>
      )}
      {data.movers === null ? (
        <p className="mv-empty">Yahoo did not send the movers this time</p>
      ) : (
        <div className="mv-lists">
          {shown.map((list) => (
            <section key={list.title} className="mv-list">
              <h3 className="mv-list-title">{list.title}</h3>
              <ul>
                {list.movers.map((mover) => (
                  <MoverRow key={mover.symbol} mover={mover} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function MoverRow({ mover }: { mover: Mover }) {
  return (
    <li>
      <a className="mv-row" href={quotePage(mover.symbol)} rel="noreferrer" title={`${mover.name}, ${price(mover.price)}`}>
        <span className="mv-who">
          <span className="mv-symbol">{mover.symbol}</span>
          {company(mover.name) !== mover.symbol && <span className="mv-company">{company(mover.name)}</span>}
        </span>
        <span className={`mv-change ${tone(mover.percent)}`}><Dir value={mover.percent} />{signed(mover.percent, pct)}</span>
      </a>
    </li>
  );
}

// One line of quotes that scrolls along the tile. The list is drawn twice so
// the loop has no seam; with reduced motion it sits still and wraps.
function Crawl({ quotes }: { quotes: Row[] }) {
  const items = quotes.map((row) => (
    <a key={row.symbol} className="stk-crawl-item" href={quotePage(row.symbol)} rel="noreferrer">
      <span className="stk-symbol">{row.label}</span>
      {failed(row) ? (
        <span className="stk-failed">{row.error}</span>
      ) : (
        <>
          <span className="stk-crawl-price">{price(row.price)}</span>
          <span className={`stk-change ${tone(row.percent)}`}><span className="stk-day"><Dir value={row.percent} />{signed(row.percent, pct)}</span></span>
        </>
      )}
    </a>
  ));
  return <CrawlTrack items={items} />;
}

// The quotes twice over, sliding left at the wall's crawl speed.
function CrawlTrack({ items }: { items: ReactNode[] }) {
  const crawl = useCrawl<HTMLDivElement>();
  return (
    <div className="stk-crawl" aria-label="Quotes">
      <div ref={crawl.ref} className="stk-crawl-track" style={crawl.style}>
        <span className="stk-crawl-run">{items}</span>
        <span className="stk-crawl-run" aria-hidden="true">
          {items}
        </span>
      </div>
    </div>
  );
}

// The day so far, with a dotted line at the previous close.
function Spark({ quote }: { quote: Quote }) {
  const values = quote.spark;
  if (values.length < 2) return <span className="stk-spark" />;
  const lo = Math.min(...values, quote.previousClose);
  const hi = Math.max(...values, quote.previousClose);
  const span = hi - lo || 1;
  const y = (v: number) => (40 - ((v - lo) / span) * 36 - 2).toFixed(1);
  const points = values.map((v, i) => `${((i / (values.length - 1)) * 120).toFixed(1)},${y(v)}`).join(" ");
  return (
    <svg className={`stk-spark ${tone(quote.percent)}`} viewBox="0 0 120 40" preserveAspectRatio="none" aria-hidden="true">
      <line x1="0" x2="120" y1={y(quote.previousClose)} y2={y(quote.previousClose)} className="stk-spark-base" vectorEffect="non-scaling-stroke" />
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

const tone = (n: number) => (n > 0.005 ? "is-up" : n < -0.005 ? "is-down" : "is-flat");

// A small triangle that points up or down, so a change reads by shape as well
// as by olive or clay, which sit close in lightness. A flat day draws none.
function Dir({ value }: { value: number }) {
  const t = tone(value);
  if (t === "is-flat") return null;
  return (
    <svg className={`stk-dir ${t}`} viewBox="0 0 10 10" aria-hidden="true">
      <path d={t === "is-up" ? "M5 1.5 9 8.5H1z" : "M5 8.5 1 1.5h8z"} />
    </svg>
  );
}

// Two decimals, more for prices under a dollar, and none past 10,000.
function price(n: number): string {
  const digits = n >= 10_000 ? 0 : n < 1 ? 4 : 2;
  return n.toLocaleString([], { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
const pct = (n: number) => `${Math.abs(n).toFixed(2)}%`;

// A price and a day's change that roll to each new quote.
function Price({ value }: { value: number }) {
  const digits = value >= 10_000 ? 0 : value < 1 ? 4 : 2;
  return <Num value={value} format={{ minimumFractionDigits: digits, maximumFractionDigits: digits }} />;
}

function Percent({ value }: { value: number }) {
  return <Num value={Math.abs(value)} prefix={value > 0 ? "+" : value < 0 ? "−" : ""} suffix="%" format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }} />;
}
// A true minus sign, as the canvas sets it.
const signed = (n: number, format: (n: number) => string) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${format(Math.abs(n))}`;
