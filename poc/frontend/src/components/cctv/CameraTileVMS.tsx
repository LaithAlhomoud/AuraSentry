"use client";

import { motion } from "framer-motion";
import { MoreVertical, Siren, Video } from "lucide-react";

export default function CameraTileVMS({
  name,
  area,
  state,
  selected,
  onClick,
  streamUrl,
  alarm,
}: {
  name: string;
  area: string;
  state: "live" | "offline";
  selected?: boolean;
  onClick?: () => void;
  streamUrl?: string;
  alarm?: boolean;
}) {
  const live = state === "live";

  return (
    <motion.button
      onClick={onClick}
      whileTap={{ scale: 0.99 }}
      whileHover={{ y: -2 }}
      className={[
        "relative text-left w-full",
        "rounded-2xl overflow-hidden",
        "border transition",
        "bg-white/[0.035]",
        alarm
          ? "border-red-400/60 shadow-[0_0_0_1px_rgba(248,113,113,0.35)]"
          : selected
            ? "border-white/25 shadow-[0_0_0_1px_rgba(255,255,255,0.10)]"
            : "border-white/10 hover:border-white/18",
      ].join(" ")}
      animate={
        alarm
          ? { boxShadow: ["0 0 0 0px rgba(248,113,113,0.28)", "0 0 0 1px rgba(248,113,113,0.45)", "0 0 0 0px rgba(248,113,113,0.28)"] }
          : undefined
      }
      transition={alarm ? { duration: 1.2, repeat: Infinity } : undefined}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={[
              "h-3 w-2 rounded-full shrink-0",
              alarm ? "bg-red-400" : live ? "bg-emerald-400" : "bg-white/30",
            ].join(" ")}
          />
          <div className="min-w-0">
            <div className="text-[13px] font-semibold truncate">{name}</div>
            <div className="text-[11px] text-white/55 truncate">{area}</div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {alarm ? (
            <span className="inline-flex items-center gap-1 text-[11px] px-2 py-1 rounded-full border bg-red-500/10 border-red-300/20 text-red-200">
              <Siren size={12} /> ALARM
            </span>
          ) : live ? (
            <span className="inline-flex items-center gap-1 text-[11px] px-2 py-1 rounded-full border bg-emerald-500/10 border-emerald-300/20 text-emerald-200">
              <Video size={12} /> LIVE
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] px-2 py-1 rounded-full border bg-white/5 border-white/10 text-white/60">
              OFFLINE
            </span>
          )}

          <MoreVertical size={16} className="text-white/45" />
        </div>
      </div>

      {/* Feed */}
      <div className="relative bg-black/80 border-t border-white/10">
        <div className="relative aspect-[16/9] overflow-hidden">
          {streamUrl ? (
            <img
              src={streamUrl}
              className="absolute inset-0 h-full w-full object-cover"
              alt={`${name} stream`}
            />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center text-white/40 text-sm">
              No stream
            </div>
          )}

          {/* Subtle VMS overlay (clean, not noisy) */}
          <div className="absolute inset-0 pointer-events-none bg-gradient-to-b from-black/0 via-black/0 to-black/55" />

          {/* Alarm wash (professional) */}
          {alarm ? (
            <div className="absolute inset-0 pointer-events-none bg-red-500/10" />
          ) : null}

          {/* Footer HUD */}
          <div className="absolute left-3 bottom-2 text-[11px] text-white/70">
            REC
          </div>
          <div className="absolute right-3 bottom-2 text-[11px] text-white/60">
            PoC • 10fps
          </div>

          {/* Corners (subtle) */}
          <div className="absolute left-2 top-2 h-3 w-3 border-l border-t border-white/25" />
          <div className="absolute right-2 top-2 h-3 w-3 border-r border-t border-white/25" />
          <div className="absolute left-2 bottom-2 h-3 w-3 border-l border-b border-white/25" />
          <div className="absolute right-2 bottom-2 h-3 w-3 border-r border-b border-white/25" />
        </div>
      </div>
    </motion.button>
  );
}
