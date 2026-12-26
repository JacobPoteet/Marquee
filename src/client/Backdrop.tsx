import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { DashboardConfig } from "../shared/schema.ts";
import type { Place } from "../shared/sun.ts";
import { chooseFrame, linkFrames, type Dynamic } from "../shared/wallpaper.ts";
import type { EditApi } from "./useEdit.ts";
import { WallpaperSheet } from "./Wallpapers.tsx";

export type Background = NonNullable<DashboardConfig["background"]>;
export type Theme = DashboardConfig["theme"];

type Props = {
  // False until the first config arrives, when nothing is known to show.
  known: boolean;
  background: Background | undefined;
  theme: Theme;
  dark: boolean;
  // The sun's phase when the wall follows it (`auto` with a place), else null.
  phase: number | null;
  // Where the wall is, for a dynamic wallpaper's schedule.
  place: Place | null;
  edit: EditApi;
  // Called once there is something to see, and whether the first picture
  // should simply be there, since the opening's own fade uncovers it.
  onShown?: () => void;
  covered?: boolean;
};

// The full-screen picture behind the tiles: a dynamic wallpaper, a folder of
// photos that rotates one `every` minutes, one photo, or the painted valley,
// so the wall never sits on a flat colour. Each new picture fades in over the
// last, so a dynamic wallpaper's next frame, or a switch to dark, fades too.
// A button in the bottom-left margin opens the wallpaper sheet.
export function Backdrop({ known, background, theme, dark, phase, place, edit, onShown, covered = false }: Props) {
  const { dynamics, settled } = useDynamics(background);
  const source = sourceOf(background, dark, phase, dynamics, settled);
  const { current, previous, instant, count, ready, skip } = usePhotoCycle(source.folder, source.image, (background?.every ?? 60) * 60_000, covered);
  const [open, setOpen] = useState(false);
  const shade = background?.dim ?? 0;
  const blur = background?.blur ?? 0;
  // A photo with no dark version steps down with the room instead.
  const dimmed = source.dimmed ? "is-dimmed" : "";

  // The valley is for when it is chosen or nothing else can show. While a
  // picture is on its way the wall holds its plain colour, or the frame's
  // small blurred copy, and the picture fades in over that: no valley
  // flashing up first on every load.
  const valley = known && (source.key === "valley" || (!source.waiting && ready && !current));

  const showing = known && (valley || current !== null);
  useEffect(() => {
    if (showing) onShown?.();
  }, [showing, onShown]);

  // Only the photo on screen and the one fading out are in the page, so a
  // folder of hundreds of photos costs two decoded images, not hundreds.
  return (
    <>
      <div className="backdrop" aria-hidden="true" style={blur ? { filter: `blur(${blur}px)`, inset: `${-blur * 2}px` } : undefined}>
        {valley && <Valley night={dark} />}
        {source.thumb && <img key={source.thumb} src={source.thumb} alt="" className={`backdrop-thumb ${dimmed}`.trim()} />}
        {previous && <img key={previous} src={previous} alt="" className={dimmed} />}
        {current && <img key={current} src={current} alt="" className={`${current === instant ? "" : "backdrop-in"} ${dimmed}`.trim()} />}
        {shade > 0 && <div className="backdrop-shade" style={{ opacity: shade }} />}
      </div>
      <WallpaperButton onOpen={() => setOpen(true)} />
      {open && (
        <WallpaperSheet
          background={background}
          theme={theme}
          following={phase !== null}
          place={place}
          dynamics={dynamics}
          shown={source.image ?? null}
          chosen={source.key}
          photos={count}
          current={source.folder ? current : null}
          onNext={skip}
          edit={edit}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

// Hidden on a wall nobody is touching, like the other controls (useAwake.ts).
function WallpaperButton({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" className="backdrop-next near" onClick={onOpen} aria-label="Wallpaper" title="Wallpaper">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="3" y="4.5" width="18" height="15" rx="2.5" />
        <path d="M3.5 16.5l5-5 4 4 2.5-2.5 5.5 5.5" />
        <circle cx="16" cy="9" r="1.5" />
      </svg>
    </button>
  );
}

// Every dynamic wallpaper's frames, by name: two links make their own, and a
// folder's come from the server once per change to the list. `settled` turns
// true once the server has answered for the list as it is now.
export function useDynamics(background: Background | undefined): { dynamics: Record<string, Dynamic>; settled: boolean } {
  const wallpapers = background?.wallpapers;
  const key = JSON.stringify(wallpapers ?? []);
  const [fetched, setFetched] = useState<{ key: string; dynamics: Record<string, Dynamic> }>({ key: "", dynamics: {} });
  useEffect(() => {
    let live = true;
    const folders = (wallpapers ?? []).filter((wallpaper) => wallpaper.folder);
    void Promise.all(
      folders.map(async (wallpaper) => {
        try {
          const response = await fetch(`/api/wallpapers/${encodeURIComponent(wallpaper.name)}`);
          return response.ok ? ([wallpaper.name, (await response.json()) as Dynamic] as const) : null;
        } catch {
          return null;
        }
      }),
    ).then((entries) => {
      if (live) setFetched({ key, dynamics: Object.fromEntries(entries.filter((entry) => entry !== null)) });
    });
    return () => {
      live = false;
    };
    // `key` stands for the list's contents; a new array with the same
    // wallpapers is no reason to fetch again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const all: Record<string, Dynamic> = { ...fetched.dynamics };
  for (const wallpaper of wallpapers ?? []) {
    const own = linkFrames(wallpaper);
    if (own) all[wallpaper.name] = own;
  }
  return { dynamics: all, settled: fetched.key === key };
}

// `thumb` is the frame's small copy, drawn blurred while the frame loads.
// `waiting` means a picture is coming that is not known yet.
export type Source = { key: string; folder?: string; image?: string; thumb?: string; dimmed: boolean; waiting?: true };

// What the backdrop shows. `wallpaper` names a dynamic wallpaper, `valley`,
// `folder` or `image`; with none named, or a name that is gone, a folder
// wins, then `image`, then the valley, as before wallpapers existed. A
// dynamic wallpaper shows its frame for the sun now, or its light or dark
// frame when the wall does not follow the sun.
export function sourceOf(background: Background | undefined, dark: boolean, phase: number | null, dynamics: Record<string, Dynamic>, settled = true): Source {
  const pick = background?.wallpaper;
  const chosen = background?.wallpapers.find((wallpaper) => wallpaper.name === pick);
  if (chosen) {
    const dynamic = dynamics[chosen.name];
    const shown = dynamic ? chooseFrame(dynamic, dark, phase) : null;
    if (shown) {
      const { src, thumb } = shown.frame;
      return { key: chosen.name, image: src, ...(thumb ? { thumb } : {}), dimmed: shown.dimmed };
    }
    // A folder's frames are still on their way; once the server has answered
    // without them, the valley stands in.
    return settled ? { key: chosen.name, dimmed: false } : { key: chosen.name, dimmed: false, waiting: true };
  }
  if (pick === "valley") return { key: "valley", dimmed: false };
  if (pick === "image" && background?.image) return { key: "image", image: background.image, dimmed: dark };
  if (background?.folder) return { key: "folder", folder: background.folder, dimmed: dark };
  if (background?.image) return { key: "image", image: background.image, dimmed: dark };
  return { key: "valley", dimmed: false };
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
// `ready` turns true once the first look for a picture has finished.
function usePhotoCycle(folder: string | undefined, image: string | undefined, everyMs: number, covered: boolean): { current: string | null; previous: string | null; instant: string | null; count: number; ready: boolean; skip: () => void } {
  const [current, setCurrent] = useState<string | null>(null);
  // Which picture the last finished look was for; ready while it is this one.
  const wanted = `${folder ?? ""}|${image ?? ""}`;
  const [lookedFor, setLookedFor] = useState<string | null>(null);
  const [previous, setPrevious] = useState<string | null>(null);
  const [count, setCount] = useState(0);
  // The first picture, when it came up behind the opening's cover.
  const [instant, setInstant] = useState<string | null>(null);
  const under = useRef(covered);
  useEffect(() => {
    under.current = covered;
  }, [covered]);
  // Moves to the next photo now and restarts the wait, so a skipped-to photo
  // gets its full `every` minutes.
  const skipRef = useRef<() => void>(() => {});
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
      if (next === shown.current) {
        setLookedFor(wanted);
        return;
      }
      // Fade in only once the photo has loaded, so it never draws half-loaded.
      if (next) await preload(next);
      if (!live) return;
      const last = shown.current;
      shown.current = next;
      setInstant(last === null && under.current ? next : null);
      setPrevious(last);
      setCurrent(next);
      setLookedFor(wanted);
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
  }, [folder, image, everyMs, wanted]);

  const skip = useCallback(() => skipRef.current(), []);
  return { current, previous, instant, count, ready: lookedFor === wanted, skip };
}

function preload(src: string): Promise<void> {
  const img = new Image();
  img.src = src;
  return img.decode().catch(() => undefined);
}

// Stars for the night theme, scattered over the sky above the ridges.
const STARS: readonly (readonly [number, number, number])[] = [
  [683, 487, 2], [1353, 14, 2.6], [212, 113, 1.2], [1883, 185, 1.2], [196, 146, 1.2], [512, 21, 2],
  [141, 393, 1.2], [477, 258, 2.6], [146, 225, 2], [121, 510, 1.2], [1160, 417, 1.6], [878, 33, 1.2],
  [1189, 89, 1.4], [231, 228, 1.4], [782, 22, 1.2], [1175, 15, 1.4], [1036, 290, 2], [1611, 91, 2.6],
  [948, 112, 1.4], [1646, 43, 1.4], [187, 224, 2.6], [1033, 430, 2], [609, 245, 1.2], [261, 188, 1.4],
  [1570, 103, 2], [883, 12, 1.2], [1585, 214, 1.6], [716, 300, 2.6], [1037, 227, 2], [160, 403, 1.6],
  [990, 301, 1.2], [144, 325, 1.6], [1345, 226, 2], [602, 315, 1.6], [66, 481, 1.6], [364, 246, 2],
  [140, 55, 1.6], [284, 330, 2], [820, 462, 2], [185, 39, 2], [1145, 76, 1.4], [1697, 145, 2.6],
  [590, 308, 1.6], [1418, 437, 1.4], [329, 19, 1.4], [495, 276, 1.2], [1013, 396, 1.4], [558, 78, 1.4],
  [878, 200, 2.6], [1179, 93, 1.4], [1434, 417, 2.6], [1361, 288, 1.2], [955, 448, 2.6], [823, 129, 2],
  [232, 171, 2], [147, 46, 1.4], [922, 38, 1.6], [1250, 14, 1.2], [1180, 35, 1.2], [764, 248, 1.2],
  [1810, 52, 2], [324, 261, 1.6], [1253, 113, 1.2], [256, 410, 2], [1003, 172, 1.2], [315, 23, 1.6],
  [1536, 72, 1.4], [1077, 11, 2.6], [760, 34, 2.6], [1892, 11, 2.6],
];

// A layered mountain valley at golden hour with drifting mist, or at night
// under a moon and stars. Also drawn small as a thumbnail in the sheet.
export function Valley({ night = false }: { night?: boolean }) {
  // Two valleys can share a page, so each names its own gradients.
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" className={night ? "valley valley-night" : "valley"}>
      <defs>
        <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
          <stop className="valley-sky-0" offset="0" stopColor="#b9b3c4" />
          <stop className="valley-sky-1" offset=".55" stopColor="#e7c3a1" />
          <stop className="valley-sky-2" offset="1" stopColor="#f2d9b8" />
        </linearGradient>
        <linearGradient id={`${id}-fog`} x1="0" y1="0" x2="0" y2="1">
          <stop className="valley-fog" offset="0" stopColor="#f5ede2" stopOpacity="0" />
          <stop className="valley-fog" offset=".5" stopColor="#f5ede2" stopOpacity=".55" />
          <stop className="valley-fog" offset="1" stopColor="#f5ede2" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="1920" height="1080" fill={`url(#${id}-sky)`} />
      <g className="valley-stars">
        {STARS.map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} style={{ animationDelay: `${-i * 0.7}s` }} />)}
      </g>
      <circle className="valley-sun" cx="1380" cy="430" r="90" fill="#f7e3c4" opacity=".9" />
      <path className="valley-ridge-1" d="M0 560 L180 470 L330 520 L520 400 L700 500 L860 430 L1040 520 L1240 380 L1420 470 L1600 410 L1780 480 L1920 440 L1920 1080 L0 1080Z" fill="#a7a596" />
      <g className="mist">
        <rect x="-120" y="470" width="2160" height="150" fill={`url(#${id}-fog)`} />
      </g>
      <path d="M0 640 L140 580 L300 630 L460 540 L620 610 L800 560 L980 640 L1160 560 L1340 620 L1520 550 L1700 620 L1920 580 L1920 1080 L0 1080Z" fill="#7d8a6c" className="valley-ridge-2" />
      <path d="M0 730 L200 670 L380 720 L560 650 L760 720 L940 680 L1120 740 L1320 670 L1500 730 L1700 690 L1920 740 L1920 1080 L0 1080Z" fill="#56664a" className="valley-ridge-3" />
      <g className="mist" style={{ animationDuration: "55s" }}>
        <rect x="-120" y="680" width="2160" height="120" fill={`url(#${id}-fog)`} opacity=".7" />
      </g>
      <path d="M0 830 L120 790 L260 820 L420 770 L600 830 L780 790 L960 840 L1140 780 L1320 830 L1500 790 L1700 840 L1920 800 L1920 1080 L0 1080Z" fill="#3a4733" className="valley-ridge-4" />
      <path d="M0 930 L160 900 L340 925 L540 890 L760 935 L960 905 L1180 940 L1400 900 L1620 935 L1920 910 L1920 1080 L0 1080Z" fill="#253022" className="valley-ridge-5" />
    </svg>
  );
}
