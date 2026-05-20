"use client";

import { useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { AlertTriangle, Cctv, Play, UploadCloud } from "lucide-react";

type Props = {
  title: string;
  subtitle: string;
  status?: "live" | "processing" | "alarm" | "offline";
  selected?: boolean;
  onClick?: () => void;
  children?: React.ReactNode; // optional embedded preview
};

export default function CameraTile({
  title,
  subtitle,
  status = "offline",
  selected = false,
  onClick,
  children,
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });

  const glow = useMemo(() => {
    if (status === "alarm")
      return "shadow-[0_0_0_1px_rgba(255,80,80,0.35),0_0_40px_rgba(255,80,80,0.25)]";
    if (status === "processing")
      return "shadow-[0_0_0_1px_rgba(255,165,0,0.25),0_0_40px_rgba(255,165,0,0.18)]";
    if (status === "live")
      return "shadow-[0_0_0_1px_rgba(91,255,196,0.22),0_0_40px_rgba(91,255,196,0.14)]";
    return "shadow-[0_0_0_1px_rgba(255,255,255,0.10)]";
  }, [status]);

  const border = useMemo(() => {
    if (selected) return "border-white/35";
    if (status === "alarm") return "border-red-300/30";
    if (status === "processing") return "border-orange-300/25";
    if (status === "live") return "border-emerald-300/20";
    return "border-white/10";
  }, [status, selected]);

  const badge = useMemo(() => {
    const base = "px-2 py-1 rounded-full text-[11px] border flex items-center gap-1";
    if (status === "alarm")
      return (
        <span className={`${base} bg-red-500/10 border-red-300/20 text-red-200`}>
          <AlertTriangle size={12} />
          ALARM
        </span>
      );
    if (status === "processing")
      return (
        <span className={`${base} bg-orange-500/10 border-orange-300/20 text-orange-200`}>
          <Play size={12} />
          PROCESSING
        </span>
      );
    if (status === "live")
      return (
        <span className={`${base} bg-emerald-500/10 border-emerald-300/20 text-emerald-200`}>
          <Cctv size={12} />
          LIVE
        </span>
      );
    return (
      <span className={`${base} bg-white/5 border-white/10 text-white/60`}>
        <Cctv size={12} />
        OFFLINE
      </span>
    );
  }, [status]);

  const onMove = (e: React.MouseEvent) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    const ry = (px - 0.5) * 10; // rotateY
    const rx = (0.5 - py) * 8;  // rotateX
    setTilt({ rx, ry });

    // sheen anchor
    el.style.setProperty("--x", `${px * 100}%`);
    el.style.setProperty("--y", `${py * 100}%`);
  };

  const onLeave = () => setTilt({ rx: 0, ry: 0 });

  return (
    <motion.div
      ref={ref}
      onMouseMove={onMove}
      onMouseLeave={onLeave}
      onClick={onClick}
      className={`relative rounded-3xl border ${border} bg-white/5 overflow-hidden cursor-pointer ${glow}`}
      style={{
        transform: `perspective(1200px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
        transformStyle: "preserve-3d",
      }}
      whileTap={{ scale: 0.99 }}
      animate={status === "alarm" ? { x: [0, -2, 2, -2, 0] } : {}}
      transition={{ duration: 0.35 }}
    >
      {/* sheen */}
      <div
        className="absolute inset-0 opacity-70"
        style={{
          background:
            "radial-gradient(800px circle at var(--x,30%) var(--y,20%), rgba(255,255,255,0.16), transparent 40%)",
        }}
      />

      {/* HUD overlay */}
      <div className="pointer-events-none absolute inset-0">
        {/* scan lines */}
        <div className="absolute inset-0 opacity-10 bg-[linear-gradient(to_bottom,rgba(255,255,255,0.22)_1px,transparent_1px)] bg-[size:1px_6px]" />
        {/* grid */}
        <div className="absolute inset-0 opacity-10 bg-[linear-gradient(to_right,rgba(255,255,255,0.18)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.18)_1px,transparent_1px)] bg-[size:44px_44px]" />

        {/* corners */}
        <div className="absolute left-3 top-3 h-4 w-4 border-l border-t border-white/40" />
        <div className="absolute right-3 top-3 h-4 w-4 border-r border-t border-white/40" />
        <div className="absolute left-3 bottom-3 h-4 w-4 border-l border-b border-white/40" />
        <div className="absolute right-3 bottom-3 h-4 w-4 border-r border-b border-white/40" />
      </div>

      <div className="relative p-4 flex items-start justify-between gap-3">
        <div>
          <div className="text-sm font-semibold">{title}</div>
          <div className="text-xs text-white/60">{subtitle}</div>
        </div>
        {badge}
      </div>

      <div className="relative px-4 pb-4">
        <div className="rounded-2xl overflow-hidden border border-white/10 bg-black min-h-[180px] flex items-center justify-center">
          {children ?? (
            <div className="text-white/60 text-sm flex items-center gap-2">
              <UploadCloud size={16} /> Upload video to activate
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}
