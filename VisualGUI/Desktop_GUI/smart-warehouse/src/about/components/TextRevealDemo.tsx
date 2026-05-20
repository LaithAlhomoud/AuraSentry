import React from "react";
import { TextRevealByWord } from "./ui/text-reveal";
import { SmokeBackground } from "./ui/spooky-smoke-animation";

export function TextRevealDemo({
  containerRef,
}: {
  containerRef: React.RefObject<HTMLDivElement | null>;
}) {
  return (
    <div className="w-full bg-transparent text-white">
      <div className="relative min-h-[300vh]">
        <div className="relative flex h-screen items-center justify-center overflow-hidden p-6 text-center">
          <div className="absolute inset-0 z-0 opacity-40">
            <SmokeBackground smokeColor="#00FFFF" />
          </div>

          <div className="relative z-10 max-w-4xl">
            <div className="mb-6 inline-block rounded-full border border-cyber-cyan/30 bg-cyber-cyan/5 px-4 py-1">
              <span className="text-[10px] font-bold uppercase tracking-[0.3em] text-cyber-cyan">
                The Innovation
              </span>
            </div>
            <h2 className="mb-6 text-6xl font-black italic uppercase leading-none tracking-tight text-white font-display">
              AI-Powered <br />
              <span className="not-italic text-cyber-cyan">Safety Architecture</span>
            </h2>
            <div className="mx-auto max-w-xl">
              <p className="text-xs font-mono uppercase tracking-widest leading-relaxed text-white/40">
                Merging high-performance Computer Vision with 3D Digital Twins to
                prevent accidents before they happen.
              </p>
            </div>
            <div className="mt-12 flex flex-col items-center justify-center gap-4">
              <p className="animate-pulse text-[10px] font-mono uppercase tracking-[0.4em] text-cyber-cyan/40">
                Scroll to explore
              </p>
              <div className="h-24 w-px bg-gradient-to-b from-cyber-cyan to-transparent shadow-[0_0_15px_rgba(0,255,255,0.5)]" />
            </div>
          </div>
        </div>

        <div className="relative z-10">
          <TextRevealByWord
            text="AuraSafety utilizes YOLOv11 models to monitor forklift proximity, pallet movements, and PPE compliance in real-time."
            className="bg-transparent"
            containerRef={containerRef}
          />
        </div>

        <div className="relative flex min-h-screen items-center justify-center overflow-hidden p-6 text-center">
          <div className="absolute inset-0 z-0 rotate-180 opacity-20">
            <SmokeBackground smokeColor="#FFB000" />
          </div>

          <div className="relative z-10 grid max-w-4xl grid-cols-1 items-center gap-8 text-left md:grid-cols-2">
            <div className="space-y-6">
              <h3 className="text-3xl font-display uppercase tracking-tighter text-cyber-amber">
                Technical Core
              </h3>
              <p className="text-xs font-mono uppercase tracking-wider leading-relaxed text-white/60">
                By integrating a FastAPI computer vision engine with a Django
                control plane and a React-based 3D Digital Twin, we provide
                complete situational awareness for modern logistics.
              </p>
              <div className="flex gap-4">
                <span className="rounded-full border border-cyber-cyan/20 px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-cyber-cyan">
                  Computer Vision
                </span>
                <span className="rounded-full border border-cyber-amber/20 px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-cyber-amber">
                  R3F Dashboard
                </span>
              </div>
            </div>

            <div className="group rounded-2xl border border-white/10 bg-white/5 p-8 backdrop-blur-xl transition-colors duration-500 hover:border-cyber-cyan/40">
              <h4 className="mb-4 text-xs font-bold uppercase tracking-widest text-cyber-cyan">
                Development Status
              </h4>
              <div className="space-y-4">
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span className="uppercase text-white/40">CV Engine (FastAPI)</span>
                  <span className="text-cyber-cyan">DEPLOYED</span>
                </div>
                <div className="h-1 w-full overflow-hidden rounded-full bg-white/5">
                  <div className="h-full w-[90%] bg-cyber-cyan" />
                </div>

                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span className="uppercase text-white/40">Control Plane (Django)</span>
                  <span className="text-cyber-cyan">ACTIVE</span>
                </div>
                <div className="h-1 w-full overflow-hidden rounded-full bg-white/5">
                  <div className="h-full w-[85%] bg-cyber-cyan" />
                </div>

                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span className="uppercase text-white/40">3D Visualizer (R3F)</span>
                  <span className="text-cyber-amber">OPTIMIZING</span>
                </div>
                <div className="h-1 w-full overflow-hidden rounded-full bg-white/5">
                  <div className="h-full w-[70%] bg-cyber-amber" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

