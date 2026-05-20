export function clamp01(x: number) {
  return Math.max(0, Math.min(1, x));
}

export function formatSec(sec: number) {
  if (!isFinite(sec)) return "—";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function bucketEventsBySecond(events: any[], bucket = 1) {
  const map = new Map<number, any[]>();
  for (const ev of events) {
    const t = typeof ev.t === "number" ? ev.t : 0;
    const k = Math.floor(t / bucket) * bucket;
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(ev);
  }
  return [...map.entries()].sort((a, b) => a[0] - b[0]);
}
