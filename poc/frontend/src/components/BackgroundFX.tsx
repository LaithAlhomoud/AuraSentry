"use client";

import { motion } from "framer-motion";

export default function BackgroundFX() {
  return (
    <div className="fixed inset-0 -z-10 overflow-hidden">
      <div className="absolute inset-0 bg-[#070a12]" />
      <div className="absolute inset-0 gridlines opacity-60" />

      {/* animated aurora blobs */}
      <motion.div
        className="absolute -top-40 -left-40 h-[520px] w-[520px] rounded-full blur-3xl"
        style={{ background: "radial-gradient(circle, rgba(91,255,196,0.35), transparent 60%)" }}
        animate={{ x: [0, 70, 0], y: [0, 40, 0] }}
        transition={{ duration: 10, repeat: Infinity, ease: "easeInOut" }}
      />
      <motion.div
        className="absolute top-20 -right-40 h-[560px] w-[560px] rounded-full blur-3xl"
        style={{ background: "radial-gradient(circle, rgba(99,102,241,0.35), transparent 60%)" }}
        animate={{ x: [0, -80, 0], y: [0, 55, 0] }}
        transition={{ duration: 12, repeat: Infinity, ease: "easeInOut" }}
      />
      <motion.div
        className="absolute -bottom-48 left-1/3 h-[620px] w-[620px] rounded-full blur-3xl"
        style={{ background: "radial-gradient(circle, rgba(255,98,195,0.22), transparent 60%)" }}
        animate={{ x: [0, 60, 0], y: [0, -50, 0] }}
        transition={{ duration: 14, repeat: Infinity, ease: "easeInOut" }}
      />

      <div className="absolute inset-0 bg-gradient-to-b from-transparent via-black/10 to-black/55" />
    </div>
  );
}
