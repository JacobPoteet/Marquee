// `?at=18:30` pretends the clock reads that time today, to look at the wall
// at dusk without waiting for it. The sun's phase and a wallpaper's
// schedule both read the clock through this.
export function pretend(now: number): number {
  const at = /^(\d{1,2}):(\d{2})$/.exec(new URLSearchParams(location.search).get("at") ?? "");
  if (!at) return now;
  const date = new Date(now);
  date.setHours(Number(at[1]), Number(at[2]), 0, 0);
  return date.getTime();
}
