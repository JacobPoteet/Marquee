import { useCallback, useEffect, useRef, useState } from "react";
import type { DashboardConfig } from "../shared/schema.ts";

type Background = NonNullable<DashboardConfig["background"]>;

// The full-screen picture behind the tiles. A folder of photos rotates, one
// `every` minutes, each fading in over the last. With no photos configured the
// wall shows a painted valley so it never sits on a flat colour. With two or
// more photos, a button in the bottom-left margin skips to the next one on
// this screen.
export function Backdrop({ background }: { background: Background | undefined }) {
  const { current, previous, count, skip } = usePhotoCycle(background);
  const shade = background?.dim ?? 0;
  const blur = background?.blur ?? 0;

  // Only the photo on screen and the one fading out are in the page, so a
  // folder of hundreds of photos costs two decoded images, not hundreds.
  return (
    <>
      <div className="backdrop" aria-hidden="true" style={blur ? { filter: `blur(${blur}px)`, inset: `${-blur * 2}px` } : undefined}>
        <Valley />
        {previous && <img key={previous} src={previous} alt="" />}
        {current && <img key={current} src={current} alt="" className={previous ? "backdrop-in" : undefined} />}
        {shade > 0 && <div className="backdrop-shade" style={{ opacity: shade }} />}
      </div>
      {count > 1 && <NextBackground onNext={skip} />}
    </>
  );
}

// How long the button stays after the pointer stops moving.
const BUTTON_IDLE_MS = 4000;

// Hidden on a wall nobody is touching; it shows while the pointer moves and
// whenever it has keyboard focus.
function NextBackground({ onNext }: { onNext: () => void }) {
  const [awake, setAwake] = useState(false);
  useEffect(() => {
    let idle: ReturnType<typeof setTimeout> | undefined;
    const wake = () => {
      setAwake(true);
      clearTimeout(idle);
      idle = setTimeout(() => setAwake(false), BUTTON_IDLE_MS);
    };
    window.addEventListener("pointermove", wake);
    window.addEventListener("pointerdown", wake);
    return () => {
      window.removeEventListener("pointermove", wake);
      window.removeEventListener("pointerdown", wake);
      clearTimeout(idle);
    };
  }, []);
  return (
    <button type="button" className={`backdrop-next${awake ? " backdrop-next-awake" : ""}`} onClick={onNext} aria-label="Next background" title="Next background">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M20 12a8 8 0 1 1-2.34-5.66" />
        <path d="M20 4v4.5h-4.5" />
      </svg>
    </button>
  );
}

// How long a new photo takes to fade in over the last; keep in step with
// .backdrop-in in styles.css.
const FADE_MS = 4000;

// The photo that follows `current` in the folder's listing as it is now. A
// photo removed from the folder starts the list again; a new one takes its
// place in name order.
export function nextPhoto(photos: readonly string[], current: string | null): string | null {
  if (photos.length === 0) return null;
  const at = current === null ? -1 : photos.indexOf(current);
  if (at === -1) return photos[0]!;
  return photos[(at + 1) % photos.length]!;
}

// A single image, or a folder listed again before each change, so a photo
// dropped into the folder joins the rotation on screens already open.
function usePhotoCycle(background: Background | undefined): { current: string | null; previous: string | null; count: number; skip: () => void } {
  const [current, setCurrent] = useState<string | null>(null);
  const [previous, setPrevious] = useState<string | null>(null);
  const [count, setCount] = useState(0);
  // Moves to the next photo now and restarts the wait, so a skipped-to photo
  // gets its full `every` minutes.
  const skipRef = useRef<() => void>(() => {});
  const folder = background?.folder;
  const image = background?.image;
  const everyMs = (background?.every ?? 60) * 60_000;
  // The photo on screen, kept across config changes so a new folder or a
  // removed image replaces it.
  const shown = useRef<string | null>(null);

  useEffect(() => {
    let live = true;
    let fade: ReturnType<typeof setTimeout> | undefined;
    const list = async (): Promise<string[]> => {
      if (!folder) return image ? [image] : [];
      try {
        const response = await fetch("/api/backgrounds");
        return response.ok ? ((await response.json()) as string[]) : [];
      } catch {
        return [];
      }
    };
    const advance = async () => {
      const photos = await list();
      if (!live) return;
      setCount(photos.length);
      const next = nextPhoto(photos, shown.current);
      if (next === shown.current) return;
      // Fade in only once the photo has loaded, so it never draws half-loaded.
      if (next) await preload(next);
      if (!live) return;
      const last = shown.current;
      shown.current = next;
      setPrevious(last);
      setCurrent(next);
      clearTimeout(fade);
      fade = setTimeout(() => live && setPrevious(null), FADE_MS + 500);
    };
    void advance();
    let id = setInterval(() => void advance(), everyMs);
    skipRef.current = () => {
      clearInterval(id);
      id = setInterval(() => void advance(), everyMs);
      void advance();
    };
    return () => {
      live = false;
      clearInterval(id);
      clearTimeout(fade);
    };
  }, [folder, image, everyMs]);

  const skip = useCallback(() => skipRef.current(), []);
  return { current, previous, count, skip };
}

function preload(src: string): Promise<void> {
  const img = new Image();
  img.src = src;
  return img.decode().catch(() => undefined);
}

// A layered mountain valley at golden hour with drifting mist.
function Valley() {
  return (
    <svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="valley-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#b9b3c4" />
          <stop offset=".55" stopColor="#e7c3a1" />
          <stop offset="1" stopColor="#f2d9b8" />
        </linearGradient>
        <linearGradient id="valley-fog" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f5ede2" stopOpacity="0" />
          <stop offset=".5" stopColor="#f5ede2" stopOpacity=".55" />
          <stop offset="1" stopColor="#f5ede2" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="1920" height="1080" fill="url(#valley-sky)" />
      <circle cx="1380" cy="430" r="90" fill="#f7e3c4" opacity=".9" />
      <path d="M0 560 L180 470 L330 520 L520 400 L700 500 L860 430 L1040 520 L1240 380 L1420 470 L1600 410 L1780 480 L1920 440 L1920 1080 L0 1080Z" fill="#a7a596" />
      <g className="mist">
        <rect x="-120" y="470" width="2160" height="150" fill="url(#valley-fog)" />
      </g>
      <path d="M0 640 L140 580 L300 630 L460 540 L620 610 L800 560 L980 640 L1160 560 L1340 620 L1520 550 L1700 620 L1920 580 L1920 1080 L0 1080Z" fill="#7d8a6c" />
      <path d="M0 730 L200 670 L380 720 L560 650 L760 720 L940 680 L1120 740 L1320 670 L1500 730 L1700 690 L1920 740 L1920 1080 L0 1080Z" fill="#56664a" />
      <g className="mist" style={{ animationDuration: "55s" }}>
        <rect x="-120" y="680" width="2160" height="120" fill="url(#valley-fog)" opacity=".7" />
      </g>
      <path d="M0 830 L120 790 L260 820 L420 770 L600 830 L780 790 L960 840 L1140 780 L1320 830 L1500 790 L1700 840 L1920 800 L1920 1080 L0 1080Z" fill="#3a4733" />
      <path d="M0 930 L160 900 L340 925 L540 890 L760 935 L960 905 L1180 940 L1400 900 L1620 935 L1920 910 L1920 1080 L0 1080Z" fill="#253022" />
    </svg>
  );
}
