"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import {
  LayoutDashboard,
  Truck,
  Package,
  ShieldCheck,
  Settings,
  Video,
  Bell,
} from "lucide-react";
import { useState } from "react";

const nav = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/command", label: "CCTV Grid", icon: Video },
  { href: "/forklift", label: "Forklift", icon: Truck },
  { href: "/pallet", label: "Pallets", icon: Package },
  { href: "/ppe", label: "PPE", icon: ShieldCheck },
];

export default function VMSLayout({
  children,
  title,
  subtitle,
}: {
  children: React.ReactNode;
  title: string;
  subtitle: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="min-h-screen">
      {/* Background cinematic */}
      <div className="fixed inset-0 -z-10 bg-[#05060b]" />
      <div className="fixed inset-0 -z-10 opacity-30 bg-[radial-gradient(circle_at_20%_10%,rgba(99,102,241,0.38),transparent_50%),radial-gradient(circle_at_85%_20%,rgba(91,255,196,0.22),transparent_52%),radial-gradient(circle_at_40%_90%,rgba(255,98,195,0.16),transparent_55%)]" />
      <div className="fixed inset-0 -z-10 opacity-[0.08] bg-[linear-gradient(to_right,rgba(255,255,255,0.8)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.8)_1px,transparent_1px)] bg-[size:72px_72px]" />

      {/* Floating Dock */}
      <div
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        className="fixed left-5 top-5 bottom-5 z-50"
      >
        <motion.aside
          className="relative h-full glass rounded-3xl overflow-hidden"
          style={{ width: open ? 260 : 72 }}
          animate={{ width: open ? 260 : 72 }}
          transition={{ type: "spring", stiffness: 220, damping: 22 }}
        >
          <div className="p-4 flex items-center gap-3">
            <div className="h-10 w-10 rounded-2xl bg-white/10 border border-white/10 flex items-center justify-center">
              <Video size={18} className="text-white/80" />
            </div>
            <motion.div
              animate={{ opacity: open ? 1 : 0 }}
              className="overflow-hidden"
            >
              <div className="text-sm font-semibold leading-tight">Aura Safety</div>
              <div className="text-xs text-white/60">Control Room</div>
            </motion.div>
          </div>

          <div className="px-2 mt-2 space-y-2">
            {nav.map((n) => (
              <DockItem key={n.href} href={n.href} label={n.label} Icon={n.icon} open={open} />
            ))}
            <div className="pt-2 border-t border-white/10 mx-2" />
            <DockItem href="#" label="Settings" Icon={Settings} open={open} disabled />
          </div>

          <div className="absolute bottom-3 left-3 right-3">
            <div className="rounded-2xl bg-white/5 border border-white/10 p-3 flex items-center justify-between">
              <div className="text-xs text-white/60">Operator</div>
              <div className="text-sm font-semibold">Laith</div>
            </div>
          </div>
        </motion.aside>
      </div>

      {/* Main content offset for dock */}
      <div className="pl-[96px] pr-6 py-6">
        {/* Top bar */}
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-xs uppercase tracking-widest text-white/60">AURA SAFETY • POC</div>
            <h1 className="mt-2 text-3xl md:text-4xl font-semibold">{title}</h1>
            <p className="mt-1 text-sm text-white/70 max-w-3xl">{subtitle}</p>
          </div>

          <div className="flex items-center gap-3">
            <button className="relative rounded-2xl px-4 py-3 glass">
              <Bell size={18} className="text-white/70" />
              <span className="absolute -top-1 -right-1 h-4 w-4 text-[10px] rounded-full bg-orange-500 text-black font-bold flex items-center justify-center">
                3
              </span>
            </button>
          </div>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45 }}
          className="mt-6"
        >
          {children}
        </motion.div>
      </div>
    </div>
  );
}

function DockItem({
  href,
  label,
  Icon,
  open,
  disabled,
}: {
  href: string;
  label: string;
  Icon: any;
  open: boolean;
  disabled?: boolean;
}) {
  const cls = disabled
    ? "opacity-40 cursor-not-allowed"
    : "hover:bg-white/10";

  const inner = (
    <div className={`w-full flex items-center gap-3 rounded-2xl px-3 py-3 border border-white/10 bg-white/5 transition ${cls}`}>
      <Icon size={18} className="text-white/75 shrink-0" />
      <motion.div animate={{ opacity: open ? 1 : 0 }} className="text-sm font-medium overflow-hidden">
        {label}
      </motion.div>
    </div>
  );

  return disabled ? (
    <div className="px-2">{inner}</div>
  ) : (
    <Link className="px-2 block" href={href}>
      {inner}
    </Link>
  );
}
