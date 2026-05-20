import { useRef } from "react";
import { TextRevealDemo } from "./components/TextRevealDemo";
import { SmokeBackground } from "./components/ui/spooky-smoke-animation";

export default function AboutHome() {
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[#07080d]">
      <div className="pointer-events-none fixed inset-0 opacity-20">
        <SmokeBackground smokeColor="#1a1c25" />
      </div>

      <header className="relative z-10 flex h-20 shrink-0 items-center border-b border-white/5 bg-black/20 px-8 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-lg border border-cyber-cyan/20 bg-cyber-cyan/10">
            <SmokeBackground smokeColor="#00FFFF" />
          </div>
          <div>
            <h1 className="text-xl font-black uppercase tracking-tighter text-white font-display">
              Aura<span className="text-cyber-cyan">Safety</span>
            </h1>
            <p className="text-[8px] font-mono uppercase tracking-[0.2em] text-white/30">
              Enterprise Safety Monitoring
            </p>
          </div>
        </div>
      </header>

      <main
        ref={scrollContainerRef}
        className="relative z-0 flex-1 overflow-y-auto overflow-x-hidden"
      >
        <TextRevealDemo containerRef={scrollContainerRef} />
      </main>

      <footer className="relative z-10 flex h-12 shrink-0 items-center justify-between border-t border-white/5 bg-black/40 px-8 backdrop-blur-sm">
        <div className="flex gap-4">
          <span className="text-[10px] font-mono text-white/20">
            STANDALONE TEST ENVIRONMENT
          </span>
          <span className="text-[10px] font-mono uppercase text-cyber-cyan/40">
            Version 1.0.0-BETA
          </span>
        </div>
        <span className="text-[10px] font-mono text-white/20">AURASAFETY © 2026</span>
      </footer>
    </div>
  );
}

