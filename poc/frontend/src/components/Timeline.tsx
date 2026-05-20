"use client";

import { formatSec } from "@/lib/utils";

export default function Timeline({
  duration,
  events,
  onSeek,
  currentTime,
}: {
  duration: number;
  events: Array<{ t?: number; type?: string }>;
  currentTime: number;
  onSeek: (t: number) => void;
}) {
  const marks = events
    .map((e) => (typeof e.t === "number" ? e.t : 0))
    .filter((t) => t >= 0 && t <= duration);

  return (
    <div className="glass rounded-2xl p-4">
      <div className="flex items-center justify-between">
        <div className="text-sm font-medium">Timeline</div>
        <div className="text-xs text-white/60">{formatSec(currentTime)} / {formatSec(duration)}</div>
      </div>

      <div className="mt-3 relative h-10 rounded-xl bg-white/5 border border-white/10 overflow-hidden">
        {/* progress */}
        <div
          className="absolute inset-y-0 left-0 bg-white/10"
          style={{ width: `${duration > 0 ? (currentTime / duration) * 100 : 0}%` }}
        />

        {/* event markers */}
        {marks.slice(0, 300).map((t, idx) => (
          <div
            key={`${t}-${idx}`}
            className="absolute top-0 h-full w-[2px] bg-orange-300/80"
            style={{ left: `${(t / duration) * 100}%` }}
            title={formatSec(t)}
          />
        ))}

        <input
          type="range"
          min={0}
          max={duration || 1}
          step={0.05}
          value={currentTime}
          onChange={(e) => onSeek(parseFloat(e.target.value))}
          className="absolute inset-0 w-full opacity-0 cursor-pointer"
        />
      </div>

      <div className="mt-2 text-xs text-white/60">
        Click/drag to scrub. Markers indicate events.
      </div>
    </div>
  );
}
