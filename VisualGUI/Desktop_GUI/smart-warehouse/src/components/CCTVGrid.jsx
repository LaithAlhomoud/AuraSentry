import { useEffect, useMemo, useState } from "react";
import useWarehouseStore, { authCapAllows } from "../store/warehouseStore";
import ZoneEditorOverlay from "./ZoneEditorOverlay";
import CalibrationOverlay from "./CalibrationOverlay";

function useNow(tickMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), tickMs);
    return () => clearInterval(t);
  }, [tickMs]);
  return now;
}

function fmtTime(tsSeconds) {
  if (!tsSeconds || typeof tsSeconds !== "number") return "—";
  const d = new Date(tsSeconds * 1000);
  return d.toLocaleTimeString();
}

function FocusDrawer({ cam, onClose }) {
  const apiBase = useWarehouseStore((s) => s.apiBase);
  const djangoBase = useWarehouseStore((s) => s.djangoBase);
  const fetchRecentEvents = useWarehouseStore((s) => s.fetchRecentEvents);
  const authEnforced = useWarehouseStore((s) => s.authEnforced);
  const caps = useWarehouseStore((s) => s.authCapabilities);
  const canManageZones = authCapAllows(authEnforced, caps, "can_manage_zones");
  const canManageIncidents = authCapAllows(authEnforced, caps, "can_manage_incidents");
  const canCalibrate = canManageZones || canManageIncidents;
  const [zoneEditorOpen, setZoneEditorOpen] = useState(false);
  const [calibOpen, setCalibOpen] = useState(false);

  const warehouseId = import.meta.env.VITE_WAREHOUSE_ID;

  const base = (apiBase || "http://127.0.0.1:8001").replace(/\/$/, "");
  const streamUrl = `${base}${cam.stream}?overlay=1`;

  const [stats, setStats] = useState(null);
  const [events, setEvents] = useState([]);

  // Poll stats + events for THIS cam
  useEffect(() => {
    let alive = true;

    const tick = async () => {
      try {
        const sRes = await fetch(`${base}/api/cam/${cam.id}/stats`);
        const sJson = sRes.ok ? await sRes.json() : null;
        if (alive) setStats(sJson);

        const evs = await fetchRecentEvents({ limit: 40, cam_id: cam.id });
        if (alive) setEvents(evs || []);
      } catch {
        if (alive) {
          setStats(null);
          setEvents([]);
        }
      }
    };

    tick();
    const i = setInterval(tick, 1500);
    return () => {
      alive = false;
      clearInterval(i);
    };
  }, [base, cam.id, fetchRecentEvents]);

  if (zoneEditorOpen) {
    return (
      <ZoneEditorOverlay
        cam={cam}
        streamUrl={streamUrl}
        djangoBase={djangoBase}
        apiBase={apiBase}
        warehouseId={warehouseId}
        onClose={() => setZoneEditorOpen(false)}
      />
    );
  }
  if (calibOpen) {
    return (
      <CalibrationOverlay
        cam={cam}
        streamUrl={streamUrl}
        apiBase={apiBase}
        warehouseId={warehouseId}
        onClose={() => setCalibOpen(false)}
      />
    );
  }

  return (
    <div className="fixed inset-0 z-[100]">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />

      {/* Panel */}
      <div className="absolute inset-x-4 top-6 bottom-6 mx-auto max-w-6xl overflow-hidden rounded-3xl border border-white/10 bg-[#0b0d14] shadow-[0_30px_120px_rgba(0,0,0,0.7)]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="min-w-0">
            <div className="truncate text-lg font-semibold text-white/90">
              {cam.name} <span className="text-white/40">•</span>{" "}
              <span className="text-white/70">{cam.area}</span>
            </div>
            <div className="text-sm text-white/45">
              #{cam.id} • {cam.feature}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {canManageZones && (
            <button
              type="button"
              onClick={() => setZoneEditorOpen(true)}
              className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 text-sm text-cyan-100 hover:bg-cyan-500/20"
            >
              Draw zones
            </button>
            )}
            {canCalibrate && cam.feature === "forklift" && (
              <button
                type="button"
                onClick={() => setCalibOpen(true)}
                className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-sm text-amber-100 hover:bg-amber-500/20"
              >
                Calibrate speed
              </button>
            )}
            <button
              onClick={onClose}
              className="rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-sm text-white/80 hover:bg-white/10"
            >
              Close
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="grid h-[calc(100%-64px)] min-h-0 grid-cols-1 lg:grid-cols-[1.6fr_1fr]">
          {/* Big stream */}
          <div className="relative min-h-0 border-b border-white/10 lg:border-b-0 lg:border-r lg:border-white/10">
            <div className="relative h-full bg-black">
              <img
                src={streamUrl}
                alt={`${cam.name} stream`}
                className="h-full w-full object-contain"
              />

              {/* Corner label */}
              <div className="absolute left-4 top-4 rounded-2xl border border-white/10 bg-black/55 px-3 py-2 text-xs text-white/80">
                Focus Mode • MJPEG overlay=1
              </div>
            </div>
          </div>

          {/* Side panel */}
          <div className="flex h-full min-h-0 flex-col overflow-hidden">
            {/* Stats */}
            <div className="border-b border-white/10 p-4">
              <div className="mb-2 text-sm font-semibold text-white/85">
                Camera Stats
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
                  <div className="text-[11px] text-white/45">Alerts today</div>
                  <div className="mt-1 text-lg font-semibold text-white/90">
                    {stats?.alerts_today ?? "—"}
                  </div>
                </div>

                <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
                  <div className="text-[11px] text-white/45">Events processed</div>
                  <div className="mt-1 text-lg font-semibold text-white/90">
                    {stats?.events_processed ?? "—"}
                  </div>
                </div>

                <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
                  <div className="text-[11px] text-white/45">Alarm</div>
                  <div className="mt-1 text-sm font-semibold">
                    {stats?.alarm ? (
                      <span className="inline-flex items-center gap-2 text-red-200">
                        <span className="h-2 w-2 rounded-full bg-red-400 animate-pulse" />
                        ACTIVE
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-2 text-emerald-200">
                        <span className="h-2 w-2 rounded-full bg-emerald-400" />
                        OK
                      </span>
                    )}
                  </div>
                </div>

                <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
                  <div className="text-[11px] text-white/45">Last event</div>
                  <div className="mt-1 text-sm font-semibold text-white/90">
                    {fmtTime(stats?.last_event_ts)}
                  </div>
                </div>
              </div>
            </div>

            {/* Recent events */}
            <div className="min-h-0 flex flex-1 flex-col p-4">
              <div className="mb-2 flex items-center justify-between">
                <div className="text-sm font-semibold text-white/85">
                  Recent Events
                </div>
                <div className="text-xs text-white/45">
                  {events.length} loaded
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto rounded-2xl border border-white/10 bg-black/30 p-3">
                {events.length === 0 ? (
                  <div className="py-6 text-center text-sm text-white/45">
                    No events yet for this camera.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {events.map((e, idx) => (
                      <div
                        key={`${e?.ts ?? "na"}-${idx}`}
                        className="rounded-xl border border-white/10 bg-white/5 p-3"
                      >
                        <div className="flex items-center justify-between">
                          <div className="text-sm font-semibold text-white/85">
                            {String(e?.type || "event")}
                          </div>
                          <div className="text-xs text-white/45">
                            {e?.ts ? fmtTime(e.ts) : "—"}
                          </div>
                        </div>
                        <div className="mt-1 text-xs text-white/60">
                          Severity: <span className="text-white/80">{String(e?.severity || "low")}</span>
                        </div>
                        {/* Small payload preview */}
                        <div className="mt-2 text-[11px] text-white/45 line-clamp-3">
                          {JSON.stringify(e)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* footer */}
            <div className="border-t border-white/10 px-4 py-3 text-[11px] text-white/45">
              Tip: edit zones/config in Django → hit FastAPI <code className="text-white/60">/api/reload</code>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function CamTile({ cam, showStats, onFocus }) {
  const apiBase = useWarehouseStore((s) => s.apiBase);
  const now = useNow(1000);

  const base = (apiBase || "http://127.0.0.1:8001").replace(/\/$/, "");
  const streamUrl = `${base}${cam.stream}?overlay=1`;

  const [health, setHealth] = useState(null); // {running, has_frame, feature}
  const [imgError, setImgError] = useState(false);

  const [stats, setStats] = useState(null); // {alerts_today, events_processed, alarm, last_event_ts}

  // Poll health
  useEffect(() => {
    let alive = true;

    const tick = async () => {
      try {
        const res = await fetch(`${base}/api/cam/${cam.id}/health`);
        if (!res.ok) throw new Error("health");
        const data = await res.json();
        if (alive) setHealth(data);
      } catch {
        if (alive) setHealth(null);
      }
    };

    tick();
    const i = setInterval(tick, 2000);
    return () => {
      alive = false;
      clearInterval(i);
    };
  }, [base, cam.id]);

  // Poll stats only if we show them (saves calls)
  useEffect(() => {
    if (!showStats) return;

    let alive = true;

    const tick = async () => {
      try {
        const res = await fetch(`${base}/api/cam/${cam.id}/stats`);
        if (!res.ok) throw new Error("stats");
        const data = await res.json();
        if (alive) setStats(data);
      } catch {
        if (alive) setStats(null);
      }
    };

    tick();
    const i = setInterval(tick, 2000);
    return () => {
      alive = false;
      clearInterval(i);
    };
  }, [base, cam.id, showStats]);

  const status = useMemo(() => {
    if (!health)
      return {
        label: "UNKNOWN",
        cls: "bg-white/5 text-white/70 border-white/10",
        dot: "bg-white/40",
      };
    if (!health.running)
      return {
        label: "OFFLINE",
        cls: "bg-red-500/10 text-red-200 border-red-500/30",
        dot: "bg-red-400",
      };
    if (!health.has_frame)
      return {
        label: "NO SIGNAL",
        cls: "bg-yellow-500/10 text-yellow-200 border-yellow-500/30",
        dot: "bg-yellow-400",
      };
    return {
      label: "LIVE",
      cls: "bg-emerald-500/10 text-emerald-200 border-emerald-500/30",
      dot: "bg-emerald-400",
    };
  }, [health]);

  return (
    <div className="group relative overflow-hidden rounded-2xl border border-white/10 bg-black/30 shadow-[0_0_0_1px_rgba(255,255,255,0.06),0_20px_60px_rgba(0,0,0,0.55)]">
      {/* Click layer for focus */}
      <button
        onClick={() => onFocus(cam)}
        className="absolute inset-0 z-[5] cursor-pointer"
        aria-label={`Focus ${cam.name}`}
        style={{ background: "transparent" }}
      />

      {/* Header */}
      <div className="absolute left-0 right-0 top-0 z-10 flex items-center justify-between px-3 py-2 bg-gradient-to-b from-black/80 to-black/10">
        <div className="min-w-0 pr-2">
          <div className="truncate text-sm font-semibold text-white/90">
            {cam.name} <span className="text-white/40">•</span>{" "}
            <span className="text-white/70">{cam.area}</span>
          </div>
          <div className="text-[11px] text-white/45">
            #{cam.id} • {cam.feature}
          </div>
        </div>

        <span
          className={[
            "inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs border",
            status.cls,
          ].join(" ")}
        >
          <span
            className={[
              "h-2 w-2 rounded-full",
              status.dot,
              status.label === "LIVE" ? "animate-pulse" : "",
            ].join(" ")}
          />
          {status.label}
        </span>
      </div>

      {/* Stream */}
      <div className="relative aspect-video w-full bg-black">
        <img
          key={streamUrl}
          src={streamUrl}
          alt={`${cam.name} stream`}
          className={[
            "h-full w-full object-cover transition",
            imgError ? "opacity-30" : "opacity-95 group-hover:opacity-100",
          ].join(" ")}
          onError={() => setImgError(true)}
          onLoad={() => setImgError(false)}
        />

        {(imgError || (health && health.running && !health.has_frame)) && (
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="rounded-2xl border border-white/10 bg-black/60 px-4 py-2 text-xs text-white/80">
              No signal • check source / decoder
            </div>
          </div>
        )}

        {/* Mini stats overlay */}
        {showStats && (
          <div className="absolute bottom-2 left-2 right-2 z-10 grid grid-cols-4 gap-2">
            <div className="rounded-xl border border-white/10 bg-black/55 px-2 py-1.5">
              <div className="text-[10px] text-white/45">Alerts</div>
              <div className="text-xs font-semibold text-white/85">
                {stats?.alerts_today ?? "—"}
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-black/55 px-2 py-1.5">
              <div className="text-[10px] text-white/45">Events</div>
              <div className="text-xs font-semibold text-white/85">
                {stats?.events_processed ?? "—"}
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-black/55 px-2 py-1.5">
              <div className="text-[10px] text-white/45">Alarm</div>
              <div className="text-xs font-semibold">
                {stats?.alarm ? (
                  <span className="text-red-200">ON</span>
                ) : (
                  <span className="text-emerald-200">OK</span>
                )}
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-black/55 px-2 py-1.5">
              <div className="text-[10px] text-white/45">Last</div>
              <div className="text-xs font-semibold text-white/85">
                {fmtTime(stats?.last_event_ts)}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between px-3 py-2 border-t border-white/10 bg-black/30">
        <div className="text-[11px] text-white/45">Click to focus</div>
        <div className="text-[11px] text-white/45">
          {new Date(now).toLocaleTimeString()}
        </div>
      </div>
    </div>
  );
}

export default function CCTVGrid() {
  const cams = useWarehouseStore((s) => s.cams);
  const backendConnected = useWarehouseStore((s) => s.backendConnected);
  const fetchCams = useWarehouseStore((s) => s.fetchCams);

  const [showStats, setShowStats] = useState(true);
  const [focusCam, setFocusCam] = useState(null);

  useEffect(() => {
    fetchCams();
  }, [fetchCams]);

  return (
    <div className="relative h-full w-full">
      {/* Focus mode */}
      {focusCam && <FocusDrawer cam={focusCam} onClose={() => setFocusCam(null)} />}

      {/* Top mini status */}
      <div className="mb-4 flex items-center justify-between">
        <div>
          <div className="text-lg font-semibold text-white/90">CCTV Grid</div>
          <div className="text-sm text-white/50">
            Dynamic cameras from backend • /api/cams
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={[
              "inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs border",
              backendConnected
                ? "bg-emerald-500/10 text-emerald-200 border-emerald-500/30"
                : "bg-red-500/10 text-red-200 border-red-500/30",
            ].join(" ")}
          >
            <span
              className={[
                "h-2 w-2 rounded-full",
                backendConnected ? "bg-emerald-400" : "bg-red-400",
              ].join(" ")}
            />
            {backendConnected ? "Backend connected" : "Backend offline"}
          </span>

          <button
            onClick={() => setShowStats((v) => !v)}
            className={[
              "rounded-xl border px-3 py-1 text-xs hover:bg-white/10",
              showStats
                ? "border-cyan-500/30 bg-cyan-500/10 text-cyan-100"
                : "border-white/10 bg-white/5 text-white/80",
            ].join(" ")}
          >
            {showStats ? "Hide stats" : "Show stats"}
          </button>

          <button
            onClick={() => fetchCams()}
            className="rounded-xl border border-white/10 bg-white/5 px-3 py-1 text-xs text-white/80 hover:bg-white/10"
          >
            Refresh
          </button>
        </div>
      </div>

      {/* Grid */}
      <div className="grid gap-4 grid-cols-1 md:grid-cols-2 xl:grid-cols-3">
        {cams.map((cam) => (
          <CamTile
            key={cam.id}
            cam={cam}
            showStats={showStats}
            onFocus={(c) => setFocusCam(c)}
          />
        ))}
      </div>

      {cams.length === 0 && (
        <div className="mt-10 rounded-2xl border border-white/10 bg-white/5 p-6 text-white/70">
          No cameras yet. Make sure FastAPI is running and `/api/cams` returns data.
        </div>
      )}
    </div>
  );
}
