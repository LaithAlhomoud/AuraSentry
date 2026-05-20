import { useEffect, useMemo, useRef, useState } from "react";
import AlertFeed from "./AlertFeed";
import ComplianceGauge from "./ComplianceGauge";
import useWarehouseStore from "../../store/warehouseStore";

export default function HUDOverlay() {
  const [isExpanded, setIsExpanded] = useState(true);
  const [panelWidth, setPanelWidth] = useState(288); // 18rem = w-72
  const isResizingRef = useRef(false);

  // NEW: prefer backend-driven counts
  const cams = useWarehouseStore((s) => s.cams || []);
  const fastapiConnected = useWarehouseStore((s) => Boolean(s.fastapiConnected));

  // You can keep simulation toggle for the Digital Twin motion demo
  const isSimulating = useWarehouseStore((s) => Boolean(s.isSimulating));
  const toggleSimulation = useWarehouseStore((s) => s.toggleSimulation);

  // NEW: backend actions (safe if not yet implemented in store)
  const fetchCams = useWarehouseStore((s) => s.fetchCams);
  const fetchSummary = useWarehouseStore((s) => s.fetchSummary);
  const addAlert = useWarehouseStore((s) => s.addAlert);
  const incidents = useWarehouseStore((s) => s.incidents || []);

  // Count cameras by feature coming from backend snapshot (/api/cams)
  const typeCounts = useMemo(() => {
    const acc = { Forklift: 0, Pallet: 0, Personnel: 0 };

    for (const cam of cams) {
      const feature = (cam?.feature || "").toLowerCase();
      if (feature === "forklift") acc.Forklift += 1;
      else if (feature === "pallet") acc.Pallet += 1;
      else if (feature === "ppe") acc.Personnel += 1; // PPE camera ~= personnel monitoring
    }

    return acc;
  }, [cams]);

  const incidentCounts = useMemo(() => {
    let open = 0;
    let acknowledged = 0;
    let resolved = 0;

    for (const inc of incidents) {
      const s = String(inc?.status || "").toLowerCase();
      if (s === "resolved") resolved += 1;
      else if (s === "acknowledged") acknowledged += 1;
      else open += 1;
    }

    return { open, acknowledged, resolved };
  }, [incidents]);

  const handleSync = async () => {
    try {
      if (typeof fetchCams === "function") await fetchCams();
      if (typeof fetchSummary === "function") await fetchSummary();
      addAlert?.({
        type: "SYSTEM",
        message: "Synced cameras + summary from backend",
        severity: "info",
      });
    } catch (e) {
      addAlert?.({
        type: "SYSTEM",
        message: "Sync failed (backend not reachable)",
        severity: "warning",
      });
    }
  };

  const handleResizeStart = (e) => {
    e.preventDefault();
    isResizingRef.current = true;
  };

  useEffect(() => {
    const handleMouseMove = (e) => {
      if (!isResizingRef.current) return;

      const rightGap = 16; // matches right-4
      const nextWidth = window.innerWidth - e.clientX - rightGap;

      const minWidth = 288;
      const maxWidth = 720;

      setPanelWidth(Math.max(minWidth, Math.min(maxWidth, nextWidth)));
    };

    const handleMouseUp = () => {
      isResizingRef.current = false;
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);

    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, []);

  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden">
      {/* Top Header Bar */}
      <div className="absolute top-0 left-0 right-0 h-16 pointer-events-auto">
        <div className="h-full glass-panel border-b border-cyan-500/20 flex items-center justify-between px-6">
          {/* Logo & Title */}
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-500 to-cyan-700 flex items-center justify-center">
                <span className="font-display font-bold text-white text-sm">SW</span>
              </div>
              <div>
                <h1 className="font-display font-bold text-white text-lg tracking-wider">
                  SMART WAREHOUSE
                </h1>
                <p className="text-[10px] text-cyan-400/70 uppercase tracking-widest">
                  Digital Twin Surveillance
                </p>
              </div>
            </div>
          </div>

          {/* Status Indicators */}
          <div className="flex items-center gap-6">
            {/* Object/cam counts (dynamic from backend cameras) */}
            <div className="flex items-center gap-4 text-xs">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 bg-amber-500 rounded animate-pulse" />
                <span className="text-gray-400">Forklifts:</span>
                <span className="text-white font-mono">{typeCounts.Forklift}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 bg-green-500 rounded" />
                <span className="text-gray-400">Personnel:</span>
                <span className="text-white font-mono">{typeCounts.Personnel}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 bg-cyan-500 rounded" />
                <span className="text-gray-400">Pallets:</span>
                <span className="text-white font-mono">{typeCounts.Pallet}</span>
              </div>
            </div>

            <div className="flex items-center gap-4 text-xs">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 bg-red-500 rounded animate-pulse" />
                <span className="text-gray-400">Open Incidents:</span>
                <span className="text-white font-mono">{incidentCounts.open}</span>
              </div>
            </div>

            {/* Backend status (real "LIVE") */}
            <div
              className={[
                "px-3 py-1.5 rounded text-xs font-mono border transition-all",
                fastapiConnected
                  ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                  : "bg-red-500/15 text-red-300 border-red-500/30",
              ].join(" ")}
              title="FastAPI connectivity"
            >
              {fastapiConnected ? "● BACKEND LIVE" : "○ BACKEND OFFLINE"}
            </div>

            {/* Simulation toggle (demo movement) */}
            <button
              onClick={toggleSimulation}
              className={[
                "px-3 py-1.5 rounded text-xs font-mono transition-all border",
                isSimulating
                  ? "bg-white/5 text-white/80 border-white/15 hover:bg-white/10"
                  : "bg-white/5 text-white/50 border-white/10 hover:bg-white/10",
              ].join(" ")}
              title="Only affects Digital Twin demo movement"
            >
              {isSimulating ? "SIM ON" : "SIM OFF"}
            </button>

            {/* Sync button (instead of demo ALERT) */}
            <button
              onClick={handleSync}
              className="px-3 py-1.5 rounded text-xs font-mono bg-cyan-500/15 text-cyan-200 border border-cyan-500/30 hover:bg-cyan-500/25 transition-all"
              title="Fetch cameras + summary from backend"
            >
              SYNC
            </button>
          </div>
        </div>
      </div>

      {/* Right Panel */}
      <div
        className={[
          "absolute top-20 right-4 bottom-4 pointer-events-auto transition-transform duration-300",
          isExpanded ? "translate-x-0" : "translate-x-[calc(100%+1rem)]",
        ].join(" ")}
        style={{ width: `${panelWidth}px` }}
      >
      {/* Resize handle */}
      <div
        onMouseDown={handleResizeStart}
        onDoubleClick={() => setPanelWidth(288)}
        className="absolute -left-1 top-0 bottom-0 w-2 cursor-col-resize z-20"
        title="Drag to resize • double-click to reset"
      >
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 h-24 w-[2px] rounded-full bg-cyan-400/30 hover:bg-cyan-300/60 transition-colors" />
      </div>

        {/* Toggle button */}
        <button
          onClick={() => setIsExpanded(!isExpanded)}
          className="absolute -left-8 top-1/2 -translate-y-1/2 w-6 h-16 glass-panel rounded-l-md flex items-center justify-center text-gray-400 hover:text-white transition-colors z-30"
        >
          <span className={`transition-transform ${isExpanded ? "" : "rotate-180"}`}>›</span>
        </button>

        <div className="h-full flex flex-col gap-4">
          {/* Compliance Gauge */}
          <ComplianceGauge />

          {/* Alert Feed */}
          <div className="flex-1 min-h-0">
            <AlertFeed />
          </div>
        </div>
      </div>

      {/* Bottom Status Bar */}
      <div className="absolute bottom-0 left-0 right-0 h-8">
        <div className="h-full glass-panel border-t border-cyan-500/20 flex items-center justify-between px-6 text-[10px] font-mono">
          <div className="flex items-center gap-4 text-gray-500">
            <span>LAT: 25.2048° N</span>
            <span>|</span>
            <span>LNG: 55.2708° E</span>
            <span>|</span>
            <span>ZONE: INDUSTRIAL-7</span>
          </div>
          <div className="flex items-center gap-4">
            <span className="text-gray-500">UPTIME: 99.97%</span>
            <span className="text-gray-500">|</span>
            <span className="flex items-center gap-1">
              <span
                className={[
                  "w-1.5 h-1.5 rounded-full",
                  fastapiConnected ? "bg-green-500 animate-pulse" : "bg-red-500",
                ].join(" ")}
              />
              <span className={fastapiConnected ? "text-green-400" : "text-red-400"}>
                {fastapiConnected ? "ALL SYSTEMS OPERATIONAL" : "BACKEND DISCONNECTED"}
              </span>
            </span>
          </div>
        </div>
      </div>

      {/* Corner decorations */}
      <div className="absolute top-16 left-0 w-20 h-20 border-l-2 border-b-2 border-cyan-500/20 rounded-bl-lg pointer-events-none" />
      <div className="absolute top-16 right-0 w-20 h-20 border-r-2 border-b-2 border-cyan-500/20 rounded-br-lg pointer-events-none" />
    </div>
  );
}
