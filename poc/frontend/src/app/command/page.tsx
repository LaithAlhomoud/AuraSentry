"use client";

import { useEffect, useMemo, useState } from "react";
import VMSLayout from "@/components/VMSLayout";
import CameraTileVMS from "@/components/cctv/CameraTileVMS";
import { BarChart3, Activity, AlertTriangle, Video, Sliders } from "lucide-react";

const API = process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000";

type CamKey = "forklift" | "pallet" | "ppe" | "off4" | "off5" | "off6";

type SummaryDTO = {
  alerts_today: number;
  events_processed: number;
  alarm_cams: number[];
};

type EventDTO = {
  ts?: number;
  time?: string;
  cam_id?: number;
  cam?: string;
  area?: string;
  type?: string;
  severity?: "low" | "medium" | "high" | "critical" | string;
  count?: number;
};

type CamStatsDTO = {
  cam_id: number;
  alerts_today: number;
  events_processed: number;
  alarm: boolean;
  last_event_ts?: number;
};

export default function CommandCenterPage() {
  const [selected, setSelected] = useState<CamKey>("forklift");

  // ✅ overlay toggle (drives ?overlay=1|0 on all streams)
  const [overlayOn, setOverlayOn] = useState(true);

  // live data from backend
  const [summary, setSummary] = useState<SummaryDTO>({
    alerts_today: 0,
    events_processed: 0,
    alarm_cams: [],
  });
  const [events, setEvents] = useState<EventDTO[]>([]);
  const [camStats, setCamStats] = useState<CamStatsDTO | null>(null);

  const overlayParam = overlayOn ? 1 : 0;

  const cams = useMemo(
    () => ({
      forklift: {
        id: 1,
        name: "Cam 01",
        area: "Forklift Zone",
        state: "live" as const,
        streamUrl: `${API}/api/cam/1/mjpeg?overlay=${overlayParam}`,
      },
      pallet: {
        id: 2,
        name: "Cam 02",
        area: "Pallet Floor",
        state: "live" as const,
        streamUrl: `${API}/api/cam/2/mjpeg?overlay=${overlayParam}`,
      },
      ppe: {
        id: 3,
        name: "Cam 03",
        area: "Entry Gate",
        state: "live" as const,
        streamUrl: `${API}/api/cam/3/mjpeg?overlay=${overlayParam}`,
      },
      off4: {
        id: 4,
        name: "Cam 04",
        area: "Aisle 4",
        state: "live" as const,
        streamUrl: `${API}/api/cam/4/mjpeg?overlay=${overlayParam}`,
      },
      off5: {
        id: 5,
        name: "Cam 05",
        area: "Dock",
        state: "live" as const,
        streamUrl: `${API}/api/cam/5/mjpeg?overlay=${overlayParam}`,
      },
      off6: {
        id: 6,
        name: "Cam 06",
        area: "Storage",
        state: "live" as const,
        streamUrl: `${API}/api/cam/6/mjpeg?overlay=${overlayParam}`,
      },
    }),
    [overlayParam]
  );

  // helper: selected cam id
  const selectedCamId = cams[selected].id;

  // Poll summary + events
  useEffect(() => {
    let alive = true;

    const fetchLoop = async () => {
      try {
        const [sRes, eRes] = await Promise.all([
          fetch(`${API}/api/summary`, { cache: "no-store" }),
          fetch(`${API}/api/events/recent?limit=12`, { cache: "no-store" }),
        ]);

        if (!alive) return;

        if (sRes.ok) setSummary(await sRes.json());
        if (eRes.ok) {
          const data = await eRes.json();
          setEvents(Array.isArray(data?.events) ? data.events : []);
        }
      } catch {
        // ignore transient errors
      }
    };

    fetchLoop();
    const t = setInterval(fetchLoop, 1200);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  // Poll selected cam stats for inspector
  useEffect(() => {
    let alive = true;

    const fetchStats = async () => {
      try {
        const res = await fetch(`${API}/api/cam/${selectedCamId}/stats`, { cache: "no-store" });
        if (!alive) return;
        if (res.ok) setCamStats(await res.json());
      } catch {
        // ignore
      }
    };

    fetchStats();
    const t = setInterval(fetchStats, 1200);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [selectedCamId]);

  const alarmSet = useMemo(() => new Set(summary.alarm_cams ?? []), [summary.alarm_cams]);

  const sevBadge = (sev?: string) => {
    const s = (sev || "").toLowerCase();
    if (s === "high" || s === "critical") {
      return { label: (sev || "High").toUpperCase(), cls: "bg-red-500/10 border-red-300/20 text-red-200" };
    }
    if (s === "medium") {
      return { label: "MEDIUM", cls: "bg-orange-500/10 border-orange-300/20 text-orange-200" };
    }
    return { label: (sev || "LOW").toUpperCase(), cls: "bg-white/5 border-white/10 text-white/70" };
  };

  // Inspector (now real stats)
  const inspector = () => {
    const c = cams[selected];

    const profile =
      selected === "forklift"
        ? {
            title: "Forklift Safety Profile",
            bullets: ["Overspeed monitoring (zone-based)", "Forklift ↔ person proximity", "Forklift ↔ forklift proximity"],
          }
        : selected === "pallet"
          ? {
              title: "Pallet Dwell Profile",
              bullets: ["Detect pallet presence", "Track dwell time per location", "Alert > 15 minutes"],
            }
          : selected === "ppe"
            ? {
                title: "PPE Gate Profile",
                bullets: ["Check critical PPE on entry", "Flag missing helmet/vest/shoes…", "Severity scoring"],
              }
            : {
                title: "Generic Camera Profile",
                bullets: ["Live looping feed", "Events enabled (basic)", "Ready for future rules"],
              };

    return (
      <div className="space-y-5">
        {/* Preview */}
        <div className="glass rounded-3xl p-4 relative overflow-hidden">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-semibold">Live Preview</div>
              <div className="text-xs text-white/60">
                {c.name} — {c.area}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {/* ✅ overlay toggle button */}
              <button
                onClick={() => setOverlayOn((v) => !v)}
                className="rounded-2xl px-3 py-2 bg-white/5 hover:bg-white/10 border border-white/10 transition text-xs"
              >
                Overlays: {overlayOn ? "ON" : "OFF"}
              </button>

              <span className="text-[11px] px-2 py-1 rounded-full border bg-emerald-500/10 border-emerald-300/20 text-emerald-200 inline-flex items-center gap-1">
                <Video size={12} /> LIVE
              </span>
            </div>
          </div>

          <div className="mt-3 rounded-2xl border border-white/10 bg-black aspect-video overflow-hidden relative">
            {/* ✅ key forces quick reconnect when overlay toggles */}
            <img
              key={`${c.id}-${overlayParam}`}
              src={c.streamUrl}
              className="absolute inset-0 h-full w-full object-cover"
              alt={`${c.name} stream`}
            />
            <div className="absolute inset-0 pointer-events-none opacity-10 bg-[linear-gradient(to_bottom,rgba(255,255,255,0.22)_1px,transparent_1px)] bg-[size:1px_7px]" />
            <div className="absolute left-3 top-3 h-4 w-4 border-l border-t border-white/30" />
            <div className="absolute right-3 top-3 h-4 w-4 border-r border-t border-white/30" />
            <div className="absolute left-3 bottom-3 h-4 w-4 border-l border-b border-white/30" />
            <div className="absolute right-3 bottom-3 h-4 w-4 border-r border-b border-white/30" />
          </div>
        </div>

        {/* Quick Stats (REAL now) */}
        <div className="grid grid-cols-2 gap-4">
          <div className="glass rounded-3xl p-4">
            <div className="text-xs text-white/60">Alerts (cam)</div>
            <div className="mt-1 text-2xl font-semibold">{camStats?.alerts_today ?? "—"}</div>
            <div className="mt-1 text-xs text-white/50">{camStats?.alarm ? "ALARM active" : "Normal"}</div>
          </div>
          <div className="glass rounded-3xl p-4">
            <div className="text-xs text-white/60">Events processed</div>
            <div className="mt-1 text-2xl font-semibold">{camStats?.events_processed ?? "—"}</div>
            <div className="mt-1 text-xs text-white/50">Live (from backend)</div>
          </div>
        </div>

        {/* Profile / Rules */}
        <div className="glass rounded-3xl p-5">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-semibold">{profile.title}</div>
              <div className="text-xs text-white/60">Rules & analytics wiring comes next.</div>
            </div>
            <div className="text-white/60">
              <Sliders size={18} />
            </div>
          </div>

          <ul className="mt-3 space-y-2 text-sm text-white/80">
            {profile.bullets.map((b) => (
              <li key={b} className="flex items-start gap-2">
                <span className="mt-2 h-1.5 w-1.5 rounded-full bg-white/60" />
                <span>{b}</span>
              </li>
            ))}
          </ul>

          <div className="mt-4 rounded-2xl border border-white/10 bg-white/5 p-3 text-xs text-white/60">
            Now: stats/events are real detections. Next: real business rules (overspeed, proximity, dwell, missing PPE).
          </div>
        </div>
      </div>
    );
  };

  return (
    <VMSLayout
      title="CCTV Grid"
      subtitle="Select a camera tile to view its feed. Videos loop as live cameras. KPIs + alerts are driven by backend events."
    >
      <div className="grid grid-cols-12 gap-5">
        {/* CENTER: camera grid */}
        <div className="col-span-12 xl:col-span-8 space-y-5">
          {/* KPI row (REAL now) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <KPI title="Active Cameras" value="6 / 6" icon={<Activity size={18} />} />
            <KPI title="Alerts Today" value={`${summary.alerts_today ?? 0}`} icon={<AlertTriangle size={18} />} />
            <KPI title="Events Processed" value={`${summary.events_processed ?? 0}`} icon={<BarChart3 size={18} />} />
          </div>

          {/* Camera tiles */}
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-3 gap-3">
            <CameraTileVMS
              {...cams.forklift}
              alarm={alarmSet.has(cams.forklift.id)}
              selected={selected === "forklift"}
              onClick={() => setSelected("forklift")}
            />
            <CameraTileVMS
              {...cams.pallet}
              alarm={alarmSet.has(cams.pallet.id)}
              selected={selected === "pallet"}
              onClick={() => setSelected("pallet")}
            />
            <CameraTileVMS
              {...cams.ppe}
              alarm={alarmSet.has(cams.ppe.id)}
              selected={selected === "ppe"}
              onClick={() => setSelected("ppe")}
            />
            <CameraTileVMS
              {...cams.off4}
              alarm={alarmSet.has(cams.off4.id)}
              selected={selected === "off4"}
              onClick={() => setSelected("off4")}
            />
            <CameraTileVMS
              {...cams.off5}
              alarm={alarmSet.has(cams.off5.id)}
              selected={selected === "off5"}
              onClick={() => setSelected("off5")}
            />
            <CameraTileVMS
              {...cams.off6}
              alarm={alarmSet.has(cams.off6.id)}
              selected={selected === "off6"}
              onClick={() => setSelected("off6")}
            />
          </div>

          {/* Alerts (REAL now) */}
          <div className="glass rounded-3xl p-5 relative overflow-hidden">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-semibold">Alerts</div>
                <div className="text-xs text-white/60">Live queue (from backend /api/events/recent)</div>
              </div>
              <button
                onClick={() => setEvents([])}
                className="rounded-2xl px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/10 transition text-sm"
              >
                Acknowledge all
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
              {events.length === 0 ? (
                <div className="rounded-2xl border border-white/10 bg-white/5 p-4 text-sm text-white/70">
                  No alerts yet.
                </div>
              ) : (
                events.map((e, i) => {
                  const b = sevBadge(e.severity);
                  return (
                    <div key={i} className="rounded-2xl border border-white/10 bg-white/5 p-4 hover:bg-white/10 transition">
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="text-xs text-white/60">{e.cam ?? `Cam ${e.cam_id ?? "?"}`}</div>
                          <div className="mt-1 text-sm font-semibold">
                            {e.type ?? "event"}
                            {typeof e.count === "number" ? ` • x${e.count}` : ""}
                          </div>
                          {e.area ? <div className="mt-1 text-xs text-white/60">{e.area}</div> : null}
                        </div>
                        <span className={`px-2 py-1 rounded-full text-xs border ${b.cls}`}>{b.label}</span>
                      </div>

                      <div className="mt-3 flex items-center justify-between text-xs text-white/60">
                        <span>{e.time ?? "—"}</span>
                        <button className="px-3 py-1 rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 transition">
                          Review
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* RIGHT: inspector */}
        <div className="col-span-12 xl:col-span-4 space-y-5">
          <div className="rounded-3xl border border-white/10 bg-white/5 p-5">
            <div className="text-sm font-semibold">Inspector</div>
            <div className="mt-1 text-sm text-white/60">
              Selected:{" "}
              <span className="text-white">
                {cams[selected].name} — {cams[selected].area}
              </span>
            </div>
          </div>

          {inspector()}
        </div>
      </div>
    </VMSLayout>
  );
}

function KPI({ title, value, icon }: { title: string; value: string; icon: React.ReactNode }) {
  return (
    <div className="rounded-3xl border border-white/10 bg-white/5 p-4">
      <div className="flex items-center justify-between">
        <div className="text-xs text-white/60">{title}</div>
        <div className="text-white/70">{icon}</div>
      </div>
      <div className="mt-2 text-2xl font-semibold">{value}</div>
      <div className="mt-1 text-xs text-white/50">Live view</div>
    </div>
  );
}