"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import BackgroundFX from "@/components/BackgroundFX";
import { ShieldCheck, Truck, Package } from "lucide-react";

const cards = [
  {
    href: "/forklift",
    title: "Forklift Safety",
    desc: "Unsafe speed + proximity (forklift↔person, forklift↔forklift).",
    icon: Truck,
    accent: "from-orange-500/30 to-orange-500/5",
  },
  {
    href: "/pallet",
    title: "Pallet Dwell",
    desc: "Detect pallets left on the floor too long (15 min threshold).",
    icon: Package,
    accent: "from-indigo-500/30 to-indigo-500/5",
  },
  {
    href: "/ppe",
    title: "PPE Gate Check",
    desc: "When people enter, check critical PPE (helmet/vest/shoes…).",
    icon: ShieldCheck,
    accent: "from-emerald-500/30 to-emerald-500/5",
  },
];

export default function HomePage() {
  return (
    <div className="min-h-screen">
      <BackgroundFX />
      <div className="mx-auto max-w-6xl px-5 py-12">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55 }}
        >
          <div className="text-xs uppercase tracking-widest text-white/60">Aura Safety • Proof of Concept</div>
          <h1 className="mt-3 text-4xl md:text-5xl font-semibold">
            Safety Vision,
            <span className="text-white/70"> reimagined.</span>
          </h1>
          <p className="mt-4 text-white/70 max-w-2xl">
            Upload one video per feature. The system processes it server-side and returns an annotated video + event timeline.
          </p>
          <Link
            href="/command"
            className="mt-6 inline-flex items-center justify-center rounded-2xl px-5 py-3 bg-white/10 hover:bg-white/15 border border-white/10 transition font-medium w-fit"
          >
            Open Command Center
          </Link>
        </motion.div>

        <div className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-5">
          {cards.map((c, idx) => (
            <motion.div
              key={c.href}
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: idx * 0.08 }}
              className="glass rounded-3xl p-5 overflow-hidden relative"
            >
              <div className={`absolute inset-0 bg-gradient-to-br ${c.accent}`} />
              <div className="relative">
                <div className="h-10 w-10 rounded-2xl glass flex items-center justify-center">
                  <c.icon size={18} className="text-white/80" />
                </div>
                <div className="mt-4 text-lg font-semibold">{c.title}</div>
                <div className="mt-1 text-sm text-white/70">{c.desc}</div>

                <Link
                  href={c.href}
                  className="mt-5 inline-flex w-full items-center justify-center rounded-2xl px-4 py-3 bg-white/10 hover:bg-white/15 border border-white/10 transition font-medium"
                >
                  Open
                </Link>
              </div>
            </motion.div>
          ))}
        </div>

        <div className="mt-10 text-xs text-white/50">
          Backend API: <span className="font-mono">{process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000"}</span>
        </div>
      </div>
    </div>
  );
}
