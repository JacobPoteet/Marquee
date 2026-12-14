import { useEffect, useState } from "react";
import type { DashboardConfig } from "../shared/schema.ts";

type Background = NonNullable<DashboardConfig["background"]>;

// The full-screen picture behind the tiles. A folder of photos rotates, one
// `every` minutes, each fading in over the last. With no photos configured the
// wall shows a painted valley so it never sits on a flat colour.
export function Backdrop({ background }: { background: Background | undefined }) {
  const photos = usePhotos(background);
  const index = useRotation(photos.length, (background?.every ?? 60) * 60_000);
  const shade = background?.dim ?? 0;
  const blur = background?.blur ?? 0;

  return (
    <div className="backdrop" aria-hidden="true" style={blur ? { filter: `blur(${blur}px)`, inset: `${-blur * 2}px` } : undefined}>
      <Valley />
      {photos.map((src, i) => (
        <img key={src} src={src} alt="" style={{ opacity: i === index ? 1 : 0 }} />
      ))}
      {shade > 0 && <div className="backdrop-shade" style={{ opacity: shade }} />}
    </div>
  );
}

// Photo URLs: the folder's listing when there is one, else the single image.
function usePhotos(background: Background | undefined): string[] {
  const [listed, setListed] = useState<string[]>([]);
  const folder = background?.folder;
  useEffect(() => {
    if (!folder) return;
    let live = true;
    fetch("/api/backgrounds")
      .then((response) => (response.ok ? (response.json() as Promise<string[]>) : []))
      .then((urls) => {
        if (live) setListed(urls);
      })
      .catch(() => {
        if (live) setListed([]);
      });
    return () => {
      live = false;
    };
  }, [folder]);
  if (folder) return listed;
  return background?.image ? [background.image] : [];
}

function useRotation(count: number, everyMs: number): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (count < 2) return;
    const id = setInterval(() => setTick((value) => value + 1), everyMs);
    return () => clearInterval(id);
  }, [count, everyMs]);
  return count === 0 ? 0 : tick % count;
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
