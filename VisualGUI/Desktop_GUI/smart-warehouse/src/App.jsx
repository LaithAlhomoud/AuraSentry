import { Suspense, useEffect, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { Preload } from "@react-three/drei";
import Scene from "./components/Scene";
import HUDOverlay from "./components/hud/HUDOverlay";
import CCTVGrid from "./components/CCTVGrid";
import AnalyticsView from "./components/AnalyticsView";
import useWarehouseStore, { authCapAllows } from "./store/warehouseStore";
import AboutHome from "./about/AboutHome";
import AuthBar from "./components/AuthBar";
import TwinFloorMapEditor from "./components/TwinFloorMapEditor";

function ViewToggle() {
  const view = useWarehouseStore((s) => s.view);
  const setView = useWarehouseStore((s) => s.setView);
  const caps = useWarehouseStore((s) => s.authCapabilities);
  const authEnforced = useWarehouseStore((s) => s.authEnforced);

  return (
    <div className="absolute left-5 top-5 z-50 flex items-center gap-2 rounded-2xl border border-white/10 bg-black/30 p-2 backdrop-blur">
      <button
        onClick={() => setView("about")}
        className={[
          "px-3 py-1.5 rounded-xl text-sm border transition",
          view === "about"
            ? "bg-white/10 text-white border-white/20"
            : "bg-transparent text-white/70 border-transparent hover:bg-white/5 hover:border-white/10",
        ].join(" ")}
      >
        Home
      </button>
      {authCapAllows(authEnforced, caps, "can_view_grid") && (
      <button
        onClick={() => setView("grid")}
        className={[
          "px-3 py-1.5 rounded-xl text-sm border transition",
          view === "grid"
            ? "bg-white/10 text-white border-white/20"
            : "bg-transparent text-white/70 border-transparent hover:bg-white/5 hover:border-white/10",
        ].join(" ")}
      >
        CCTV Grid
      </button>
      )}
      {authCapAllows(authEnforced, caps, "can_view_twin") && (
      <button
        onClick={() => setView("twin")}
        className={[
          "px-3 py-1.5 rounded-xl text-sm border transition",
          view === "twin"
            ? "bg-white/10 text-white border-white/20"
            : "bg-transparent text-white/70 border-transparent hover:bg-white/5 hover:border-white/10",
        ].join(" ")}
      >
        Digital Twin
      </button>
      )}
      {authCapAllows(authEnforced, caps, "can_view_analytics") && (
      <button
        onClick={() => setView("analytics")}
        className={[
          "px-3 py-1.5 rounded-xl text-sm border transition",
          view === "analytics"
            ? "bg-white/10 text-white border-white/20"
            : "bg-transparent text-white/70 border-transparent hover:bg-white/5 hover:border-white/10",
        ].join(" ")}
      >
       Analytics
      </button>
      )}
    </div>
  );
}

function App() {
  const view = useWarehouseStore((s) => s.view);
  const setView = useWarehouseStore((s) => s.setView);
  const authEnforced = useWarehouseStore((s) => s.authEnforced);
  const caps = useWarehouseStore((s) => s.authCapabilities);
  const [twinFloorEditorOpen, setTwinFloorEditorOpen] = useState(false);
  const warehouseId = import.meta.env.VITE_WAREHOUSE_ID;

  useEffect(() => {
    if (!authEnforced) return;
    if (view === "grid" && !authCapAllows(authEnforced, caps, "can_view_grid")) setView("about");
    else if (view === "twin" && !authCapAllows(authEnforced, caps, "can_view_twin")) setView("about");
    else if (view === "analytics" && !authCapAllows(authEnforced, caps, "can_view_analytics")) setView("about");
  }, [view, authEnforced, caps, setView]);

  // demo sim (kept)
  const { simulateMovement, updateComplianceScore, isSimulating } = useWarehouseStore();

  // backend polling (NEW)
  const fetchCams = useWarehouseStore((s) => s.fetchCams);
  const fetchTwinFloorLayout = useWarehouseStore((s) => s.fetchTwinFloorLayout);
  const fetchSummary = useWarehouseStore((s) => s.fetchSummary);
  const fetchRecentEvents = useWarehouseStore((s) => s.fetchRecentEvents);
  const ingestBackendEvents = useWarehouseStore((s) => s.ingestBackendEvents);
  const initDjangoAuth = useWarehouseStore((s) => s.initDjangoAuth);

  useEffect(() => {
    initDjangoAuth();
  }, [initDjangoAuth]);

  // Simulation loop for demo (keep it for now)
  useEffect(() => {
    if (!isSimulating) return;
    const interval = setInterval(() => {
      simulateMovement();
      updateComplianceScore();
    }, 100);
    return () => clearInterval(interval);
  }, [isSimulating, simulateMovement, updateComplianceScore]);

  // Poll backend (cams less frequent, events/summary more frequent)
  useEffect(() => {
    let alive = true;

    const tickCams = async () => {
      await fetchCams();
      await fetchTwinFloorLayout();
    };

    const tickSummaryAndEvents = async () => {
      const evs = await fetchRecentEvents({ limit: 30 });
      if (alive) ingestBackendEvents(evs);
      await fetchSummary();
      const s = useWarehouseStore.getState();
      await s.fetchIncidents({
        status: s.incidentStatusFilter,
        limit: 50,
        silent: true,
      });
    };

    tickCams();
    tickSummaryAndEvents();

    const camsI = setInterval(tickCams, 5000);
    const evI = setInterval(tickSummaryAndEvents, 1000);

    return () => {
      alive = false;
      clearInterval(camsI);
      clearInterval(evI);
    };
  }, [fetchCams, fetchTwinFloorLayout, fetchRecentEvents, ingestBackendEvents, fetchSummary]);

  return (
    <div className="relative w-full h-full overflow-hidden">
      {/* 🔥 nicer background */}
      <div className="absolute inset-0 bg-[#07080d]" />
      <div className="absolute inset-0 opacity-70 bg-[radial-gradient(circle_at_20%_10%,rgba(0,255,255,0.18),transparent_40%),radial-gradient(circle_at_80%_20%,rgba(255,176,0,0.12),transparent_45%),radial-gradient(circle_at_50%_90%,rgba(140,80,255,0.14),transparent_50%)]" />
      <div className="absolute inset-0 bg-[linear-gradient(to_bottom,rgba(255,255,255,0.04),transparent_30%,rgba(0,0,0,0.6))]" />

      <ViewToggle />
      <AuthBar />

      {/* MAIN CONTENT */}
      {view === "about" ? (
        <div className="relative z-10 h-full w-full">
          <AboutHome />
        </div>
      ) : view === "twin" ? (
        <div className="relative w-full h-full">
          {authCapAllows(authEnforced, caps, "can_manage_zones") && (
            <button
              type="button"
              onClick={() => setTwinFloorEditorOpen(true)}
              className="absolute right-4 top-[4.5rem] z-[120] rounded-xl border border-cyan-500/25 bg-black/50 px-3 py-2 text-xs font-medium text-cyan-100/95 backdrop-blur hover:bg-cyan-500/10"
            >
              Edit floor map
            </button>
          )}
          {twinFloorEditorOpen && (
            <TwinFloorMapEditor warehouseId={warehouseId} onClose={() => setTwinFloorEditorOpen(false)} />
          )}
          <Canvas
            shadows
            dpr={[1, 2]}
            camera={{ position: [25, 20, 25], fov: 50, near: 0.1, far: 1000 }}
            gl={{ antialias: true, alpha: false, powerPreference: "high-performance" }}
          >
            <color attach="background" args={["#0A0A0F"]} />
            <fog attach="fog" args={["#0A0A0F", 30, 80]} />
            <Suspense fallback={null}>
              <Scene />
              <Preload all />
            </Suspense>
          </Canvas>

          <HUDOverlay />
          <div className="absolute bottom-2 left-2 text-[10px] text-white/30 font-mono">
            SMART WAREHOUSE v1.0 | DIGITAL TWIN SURVEILLANCE
          </div>
        </div>
      ) : view === "grid" ? (
        <div className="relative z-10 h-full min-h-0 w-full overflow-y-auto overflow-x-hidden overscroll-y-contain p-6">
          <CCTVGrid />
        </div>
      ) : (
        <div className="relative z-10 h-full min-h-0 w-full overflow-y-auto overflow-x-hidden overscroll-y-contain p-6">
          <AnalyticsView />
        </div>
      )}
    </div>
  );
}

export default App;
