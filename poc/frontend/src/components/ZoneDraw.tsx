"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ZoneNorm } from "@/lib/types";
import { clamp01 } from "@/lib/utils";

type Props = {
  videoUrl?: string; // local object URL for uploaded video
  onZoneChange: (z: ZoneNorm) => void;
  initialZone?: ZoneNorm;
};

export default function ZoneDraw({ videoUrl, onZoneChange, initialZone }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [zone, setZone] = useState<ZoneNorm>(
    initialZone ?? { x1: 0.2, y1: 0.15, x2: 0.8, y2: 0.9 }
  );

  const [drag, setDrag] = useState<null | { sx: number; sy: number; ex: number; ey: number }>(null);

  const draw = () => {
    const v = videoRef.current;
    const c = canvasRef.current;
    if (!v || !c) return;

    const ctx = c.getContext("2d");
    if (!ctx) return;

    const W = c.width;
    const H = c.height;
    ctx.clearRect(0, 0, W, H);

    // Draw zone rect
    const x1 = zone.x1 * W;
    const y1 = zone.y1 * H;
    const x2 = zone.x2 * W;
    const y2 = zone.y2 * H;

    ctx.strokeStyle = "rgba(255,165,0,0.95)";
    ctx.lineWidth = 2;
    ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);

    ctx.fillStyle = "rgba(255,165,0,0.12)";
    ctx.fillRect(x1, y1, x2 - x1, y2 - y1);

    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.font = "12px ui-sans-serif, system-ui";
    ctx.fillText("ZONE", x1 + 8, y1 + 18);
  };

  useEffect(() => {
    draw();
    onZoneChange(zone);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zone]);

  const onPointerDown = (e: React.PointerEvent) => {
    const c = canvasRef.current;
    if (!c) return;
    const rect = c.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    setDrag({ sx: x, sy: y, ex: x, ey: y });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const c = canvasRef.current;
    if (!c) return;
    const rect = c.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    setDrag({ ...drag, ex: x, ey: y });

    // live update zone
    const W = c.width;
    const H = c.height;
    const x1 = clamp01(Math.min(drag.sx, x) / W);
    const y1 = clamp01(Math.min(drag.sy, y) / H);
    const x2 = clamp01(Math.max(drag.sx, x) / W);
    const y2 = clamp01(Math.max(drag.sy, y) / H);
    setZone({ x1, y1, x2, y2 });
  };

  const onPointerUp = () => setDrag(null);

  return (
    <div className="glass rounded-2xl p-4">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-sm font-medium">Zone</div>
          <div className="text-xs text-white/60">Drag a rectangle over the preview.</div>
        </div>
        <button
          className="rounded-full px-3 py-1 text-xs glass hover:bg-white/10 transition"
          onClick={() => setZone({ x1: 0.2, y1: 0.15, x2: 0.8, y2: 0.9 })}
          type="button"
        >
          Reset
        </button>
      </div>

      <div className="mt-3 relative w-full aspect-video rounded-xl overflow-hidden border border-white/10">
        <video
          ref={videoRef}
          src={videoUrl}
          className="absolute inset-0 h-full w-full object-contain bg-black"
          controls
        />
        <canvas
          ref={canvasRef}
          className="absolute inset-0 h-full w-full touch-none"
          width={1280}
          height={720}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerLeave={onPointerUp}
        />
      </div>

      <div className="mt-3 text-xs text-white/70 font-mono">
        {JSON.stringify(zone)}
      </div>
    </div>
  );
}
