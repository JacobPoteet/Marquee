import type { Icon } from "./conditions.ts";

// Line icons on a 24-unit grid, drawn in the tile's ink. Clear and partly
// cloudy switch to a moon at night.
export function WeatherIcon({ icon, day = true, className }: { icon: Icon; day?: boolean; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths(icon, day)}
    </svg>
  );
}

const cloud = "M7 18h10a4 4 0 0 0 .6-7.96A6 6 0 0 0 6.1 11 3.5 3.5 0 0 0 7 18z";
const smallCloud = "M8.5 19h8a3.2 3.2 0 0 0 .5-6.37A4.8 4.8 0 0 0 7.8 13.4 2.8 2.8 0 0 0 8.5 19z";
const moon = "M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z";

function sun(cx: number, cy: number, r: number, ray: number) {
  const rays = Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI) / 4;
    const x1 = cx + Math.cos(a) * (r + 1.6);
    const y1 = cy + Math.sin(a) * (r + 1.6);
    const x2 = cx + Math.cos(a) * (r + 1.6 + ray);
    const y2 = cy + Math.sin(a) * (r + 1.6 + ray);
    return <path key={i} d={`M${x1.toFixed(2)} ${y1.toFixed(2)}L${x2.toFixed(2)} ${y2.toFixed(2)}`} />;
  });
  return (
    <>
      <circle cx={cx} cy={cy} r={r} />
      {rays}
    </>
  );
}

function drops(kind: "drizzle" | "rain" | "snow" | "storm") {
  if (kind === "snow") {
    return [8, 12, 16].map((x, i) => <circle key={x} cx={x} cy={i === 1 ? 21.5 : 20.5} r={0.6} fill="currentColor" />);
  }
  if (kind === "storm") return <path d="M12.5 17.5 10.5 21h3l-2 3" />;
  const len = kind === "drizzle" ? 1 : 2.2;
  return [8.5, 12.5, 16.5].map((x) => <path key={x} d={`M${x} 19.5l-0.6 ${len}`} />);
}

function paths(icon: Icon, day: boolean) {
  switch (icon) {
    case "clear":
      return day ? sun(12, 12, 4, 2.2) : <path d={moon} />;
    case "partly":
      return (
        <>
          {day ? sun(9, 8.5, 3, 1.5) : <path d="M14 9.2A5 5 0 1 1 7.6 3a4 4 0 0 0 6.4 6.2z" />}
          <path d={smallCloud} />
        </>
      );
    case "cloudy":
      return <path d={cloud} />;
    case "fog":
      return (
        <>
          <path d="M7 14h10a4 4 0 0 0 .6-7.96A6 6 0 0 0 6.1 7 3.5 3.5 0 0 0 7 14z" />
          <path d="M4 18h16M6 21h12" />
        </>
      );
    default:
      return (
        <>
          <path d="M7 16h10a4 4 0 0 0 .6-7.96A6 6 0 0 0 6.1 9 3.5 3.5 0 0 0 7 16z" />
          {drops(icon)}
        </>
      );
  }
}
