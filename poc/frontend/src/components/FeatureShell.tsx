"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowLeft } from "lucide-react";
import BackgroundFX from "./BackgroundFX";

export default function FeatureShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen">
      <BackgroundFX />
      <div className="mx-auto max-w-6xl px-5 py-8">
        <div className="flex items-center justify-between gap-4">
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-full px-4 py-2 glass hover:bg-white/10 transition"
          >
            <ArrowLeft size={16} />
            Dashboard
          </Link>

          <div className="text-right">
            <div className="text-xs uppercase tracking-widest text-white/60">Aura Safety • PoC</div>
          </div>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="mt-6"
        >
          <h1 className="text-3xl md:text-4xl font-semibold">{title}</h1>
          <p className="mt-2 text-white/70 max-w-3xl">{subtitle}</p>
        </motion.div>

        <div className="mt-8">{children}</div>
      </div>
    </div>
  );
}
