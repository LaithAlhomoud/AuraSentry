import { useEffect, useMemo, useRef, useState } from "react";
import useWarehouseStore, { authCapAllows } from "../../store/warehouseStore";

function getSnapshotPathFromAlert(alert) {
  const r = alert?.raw;
  if (!r) return null;
  return r.snapshot_path || r.payload?.snapshot_path || null;
}

/** Build FastAPI URL for a repo-relative evidence JPG (handles Windows paths and optional `evidence/` prefix). */
function evidenceUrlFromPath(snapshotPath, apiBase) {
  if (!snapshotPath) return null;
  const p = String(snapshotPath).trim();
  if (/^https?:\/\//i.test(p)) return p;
  const norm = p.replace(/\\/g, "/");
  const lower = norm.toLowerCase();
  const marker = "evidence/";
  const idx = lower.indexOf(marker);
  const rel = idx >= 0 ? norm.slice(idx + marker.length) : norm.replace(/^\.?\//, "");
  const parts = rel.split("/").filter(Boolean).map((seg) => encodeURIComponent(seg));
  if (!parts.length) return null;
  const base = (apiBase || "").replace(/\/$/, "");
  return `${base}/evidence/${parts.join("/")}`;
}

export default function AlertFeed() {
  const alerts = useWarehouseStore((s) => s.alerts);
  const clearAlerts = useWarehouseStore((s) => s.clearAlerts);
  const fastapiConnected = useWarehouseStore((s) => s.fastapiConnected);

  const incidents = useWarehouseStore((s) => s.incidents);
  const incidentsLoading = useWarehouseStore((s) => s.incidentsLoading);
  const incidentsError = useWarehouseStore((s) => s.incidentsError);
  const incidentStatusFilter = useWarehouseStore((s) => s.incidentStatusFilter);
  const setIncidentStatusFilter = useWarehouseStore((s) => s.setIncidentStatusFilter);
  const fetchIncidents = useWarehouseStore((s) => s.fetchIncidents);
  const acknowledgeIncident = useWarehouseStore((s) => s.acknowledgeIncident);
  const resolveIncident = useWarehouseStore((s) => s.resolveIncident);
  const authEnforced = useWarehouseStore((s) => s.authEnforced);
  const caps = useWarehouseStore((s) => s.authCapabilities);
  const canManageIncidents = authCapAllows(authEnforced, caps, "can_manage_incidents");
  const focusTwinFromAlert = useWarehouseStore((s) => s.focusTwinFromAlert);
  const clearTwinFocus = useWarehouseStore((s) => s.clearTwinFocus);
  const selectedObject = useWarehouseStore((s) => s.selectedObject);
  const apiBase = useWarehouseStore((s) => s.apiBase);

  const scrollRef = useRef(null);

  // UI state
  const [paused, setPaused] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const [filter, setFilter] = useState("all"); // all | critical | warning | info
  const [sourceMode, setSourceMode] = useState("live"); // live | incidents
  const [actionBusyId, setActionBusyId] = useState(null);
  const [hideWorkflowError, setHideWorkflowError] = useState(false);
  const [evidenceAlert, setEvidenceAlert] = useState(null);
  const [evidenceImgFailed, setEvidenceImgFailed] = useState(false);

  useEffect(() => {
    setHideWorkflowError(false);
  }, [incidentsError]);

  useEffect(() => {
    setEvidenceImgFailed(false);
  }, [evidenceAlert]);

  const incidentRows = useMemo(() => {
    return (incidents || []).map((inc) => ({
      id: inc.id,
      timestamp: inc.event_ts || inc.created_at,
      type: inc.event_type || "INCIDENT",
      severity: inc.severity || "info",
      status: inc.status || "new",
      message: `${inc?.camera?.name || "Unknown Cam"}${inc?.camera?.area ? ` • ${inc.camera.area}` : ""}: ${inc.event_type}`,
      raw: inc,
    }));
  }, [incidents]);

  // Freeze view when paused
  const viewAlerts = useMemo(() => {
    const baseRows = sourceMode === "incidents"
      ? incidentRows
      : (paused ? alerts.slice() : alerts);

    if (filter === "all") return baseRows;
    return baseRows.filter((a) => (a?.severity || "").toLowerCase() === filter);
  }, [sourceMode, incidentRows, alerts, paused, filter]);

  // Auto-scroll to latest alert (top of list)
  useEffect(() => {
    if (!autoScroll) return;
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [viewAlerts, autoScroll]);

  useEffect(() => {
    if (sourceMode !== "incidents") return;
    fetchIncidents({ status: incidentStatusFilter, limit: 50 });
  }, [sourceMode, incidentStatusFilter, fetchIncidents]);

  const getSeverityColor = (severity) => {
    switch ((severity || "").toLowerCase()) {
      case "critical":
        return "text-red-300";
      case "warning":
        return "text-yellow-300";
      case "info":
        return "text-cyan-300";
      default:
        return "text-gray-300";
    }
  };

  const getSeverityIcon = (severity) => {
    switch ((severity || "").toLowerCase()) {
      case "critical":
        return "▲";
      case "warning":
        return "◆";
      case "info":
        return "●";
      default:
        return "○";
    }
  };

  const getTypeBadge = (type) => {
    const t = String(type || "").toUpperCase();
    if (t === "PPE") return "bg-purple-900/40 text-purple-200 border-purple-500/20";
    if (t === "SPEED") return "bg-orange-900/40 text-orange-200 border-orange-500/20";
    if (t === "PALLET") return "bg-cyan-900/40 text-cyan-200 border-cyan-500/20";
    if (t === "PROXIMITY") return "bg-red-900/30 text-red-200 border-red-500/20";
    if (t === "ZONE") return "bg-blue-900/40 text-blue-200 border-blue-500/20";
    return "bg-white/5 text-white/70 border-white/10";
  };

  const getStatusBadge = (status) => {
    const s = String(status || "").toLowerCase();
    if (s === "new") return "bg-red-900/30 text-red-200 border-red-500/20";
    if (s === "acknowledged") return "bg-yellow-900/30 text-yellow-200 border-yellow-500/20";
    if (s === "resolved") return "bg-green-900/30 text-green-200 border-green-500/20";
    return "bg-white/5 text-white/70 border-white/10";
  };

  const formatDateTime = (timestamp) => {
    const d = new Date(timestamp);
    if (Number.isNaN(d.getTime())) return "—";
    const now = new Date();
    const opts = {
      month: "short",
      day: "numeric",
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    };
    if (d.getFullYear() !== now.getFullYear()) opts.year = "numeric";
    return d.toLocaleString(undefined, opts);
  };

  const evidenceModalUrl = useMemo(
    () => evidenceUrlFromPath(getSnapshotPathFromAlert(evidenceAlert), apiBase),
    [evidenceAlert, apiBase]
  );

  const chipClass = (active) =>
    [
      "px-2 py-1 rounded-lg text-[11px] font-mono border transition",
      active ? "bg-white/10 text-white border-white/20" : "bg-transparent text-white/60 border-white/10 hover:bg-white/5",
    ].join(" ");

  return (
    <div className="glass-panel rounded-lg p-4 h-full flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <span
            className={[
              "w-2 h-2 rounded-full",
              fastapiConnected ? "bg-green-400 animate-pulse" : "bg-red-400",
            ].join(" ")}
            title={fastapiConnected ? "Backend connected" : "Backend disconnected"}
          />
          <h3 className="text-sm font-display font-bold text-white tracking-wider">
            {sourceMode === "incidents" ? "INCIDENT WORKFLOW" : "LIVE ALERTS"}
          </h3>
          <span className="text-[10px] font-mono text-white/40">
              {sourceMode === "incidents"
                ? (incidentsLoading ? "LOADING INCIDENTS" : "INCIDENT WORKFLOW")
                : (fastapiConnected ? "CONNECTED" : "OFFLINE")}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setSourceMode("live")}
              className={chipClass(sourceMode === "live")}
            >
              LIVE
            </button>
            <button
              onClick={() => setSourceMode("incidents")}
              className={chipClass(sourceMode === "incidents")}
            >
              INCIDENTS
            </button>
          </div>

          <span className="text-xs text-white/40 font-mono">
            {viewAlerts.length}/{sourceMode === "incidents" ? incidents.length : alerts.length}
          </span>

          <button
            onClick={() => setPaused((p) => !p)}
            className={[
              "px-2 py-1 rounded-lg text-[11px] font-mono border transition",
              paused
                ? "bg-yellow-500/15 text-yellow-200 border-yellow-500/20"
                : "bg-white/5 text-white/70 border-white/10 hover:bg-white/10",
            ].join(" ")}
          >
            {paused ? "RESUME" : "PAUSE"}
          </button>

          <button
            onClick={() => {
              if (sourceMode === "live") {
                clearAlerts();
              } else {
                fetchIncidents({ status: incidentStatusFilter, limit: 50 });
              }
            }}
            className="px-2 py-1 rounded-lg text-[11px] font-mono bg-red-500/15 text-red-200 border border-red-500/20 hover:bg-red-500/25 transition"
          >
            {sourceMode === "live" ? "CLEAR" : "REFRESH"}
          </button>
          <button
            onClick={clearTwinFocus}
            className="px-2 py-1 rounded-lg text-[11px] font-mono bg-white/5 text-white/70 border border-white/10 hover:bg-white/10 transition"
          >
            CLEAR FOCUS
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button className={chipClass(filter === "all")} onClick={() => setFilter("all")}>
            ALL
          </button>
          <button className={chipClass(filter === "critical")} onClick={() => setFilter("critical")}>
            CRITICAL
          </button>
          <button className={chipClass(filter === "warning")} onClick={() => setFilter("warning")}>
            WARNING
          </button>
          <button className={chipClass(filter === "info")} onClick={() => setFilter("info")}>
            INFO
          </button>
        </div>

        <button
          onClick={() => setAutoScroll((s) => !s)}
          className={[
            "px-2 py-1 rounded-lg text-[11px] font-mono border transition",
            autoScroll
              ? "bg-cyan-500/15 text-cyan-200 border-cyan-500/20"
              : "bg-white/5 text-white/60 border-white/10 hover:bg-white/10",
          ].join(" ")}
          title="Auto-scroll to newest"
        >
          {autoScroll ? "AUTO-SCROLL" : "MANUAL"}
        </button>
      </div>

      {sourceMode === "incidents" && (
        <div className="mb-3 flex items-center gap-2">
          <button
            className={chipClass(incidentStatusFilter === "new")}
            onClick={() => setIncidentStatusFilter("new")}
          >
            NEW
          </button>
          <button
            className={chipClass(incidentStatusFilter === "acknowledged")}
            onClick={() => setIncidentStatusFilter("acknowledged")}
          >
            ACKNOWLEDGED
          </button>
          <button
            className={chipClass(incidentStatusFilter === "resolved")}
            onClick={() => setIncidentStatusFilter("resolved")}
          >
            RESOLVED
          </button>
          <button
            className={chipClass(incidentStatusFilter === "all")}
            onClick={() => setIncidentStatusFilter("all")}
          >
            ALL
          </button>
        </div>
      )}

      {sourceMode === "incidents" && incidentsError && !hideWorkflowError && (
        <div className="mb-2 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-100/95 font-mono">
          <span className="min-w-0 flex-1 break-words">{incidentsError}</span>
          <button
            type="button"
            onClick={() => setHideWorkflowError(true)}
            className="shrink-0 rounded border border-rose-400/30 px-2 py-0.5 text-[10px] hover:bg-rose-500/20"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Terminal log */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto terminal-scroll rounded-lg bg-black/45 ring-1 ring-white/10 p-2 font-mono text-xs"
      >
        {viewAlerts.length === 0 ? (
          <div className="text-white/40 text-center py-6">
            {sourceMode === "incidents"
              ? (incidents.length === 0 ? "No incidents recorded" : "No incidents match this filter")
              : (alerts.length === 0 ? "No alerts recorded" : "No alerts match this filter")}
          </div>
        ) : (
          <div className="space-y-1">
            {viewAlerts.map((alert, i) => {
              const isNewest = i === 0 && !paused;
              const sev = (alert?.severity || "").toLowerCase();
              return (
                <div
                  key={alert.id || i}
                  role="button"
                  tabIndex={0}
                  title="Click to view evidence"
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setEvidenceAlert(alert);
                    }
                  }}
                  onClick={() => setEvidenceAlert(alert)}
                  className={[
                    "flex items-start gap-2 py-1.5 px-1 rounded-md border-b border-white/5 cursor-pointer transition",
                    isNewest ? "bg-white/5" : "",
                    sev === "critical" ? "shadow-[0_0_0_1px_rgba(239,68,68,0.15)]" : "",
                    "hover:bg-white/7",
                  ].join(" ")}
                >
                  <span className={`${getSeverityColor(alert.severity)} flex-shrink-0`}>
                    {getSeverityIcon(alert.severity)}
                  </span>

                  <span className="text-white/35 flex-shrink-0 text-[10px] leading-tight tabular-nums whitespace-nowrap">
                    [{formatDateTime(alert.timestamp)}]
                  </span>

                  <span
                    className={[
                      "px-1.5 py-0.5 rounded text-[10px] leading-none border flex-shrink-0",
                      getTypeBadge(alert.type),
                    ].join(" ")}
                  >
                    {String(alert.type || "EVENT").toUpperCase()}
                  </span>

                  {sourceMode === "incidents" && alert?.status && (
                    <span
                      className={[
                        "px-1.5 py-0.5 rounded text-[10px] leading-none border flex-shrink-0",
                        getStatusBadge(alert.status),
                      ].join(" ")}
                    >
                      {String(alert.status).toUpperCase()}
                    </span>
                  )}

                  <span className={`${getSeverityColor(alert.severity)} break-words min-w-0 flex-1`}>
                    {alert.message}
                  </span>
                  {sourceMode === "incidents" && alert?.raw?.id && canManageIncidents && (
                    <div className="ml-auto flex items-center gap-2 flex-shrink-0">
                      {alert.status === "new" && (
                        <button
                          type="button"
                          disabled={!!actionBusyId}
                          onClick={async (e) => {
                            e.stopPropagation();
                            if (actionBusyId) return;
                            const id = alert.raw.id;
                            setActionBusyId(id);
                            try {
                              await acknowledgeIncident(id);
                            } finally {
                              setActionBusyId(null);
                            }
                          }}
                          className="px-2 py-1 rounded bg-yellow-500/15 text-yellow-200 border border-yellow-500/20 hover:bg-yellow-500/25 transition disabled:opacity-40 disabled:pointer-events-none"
                        >
                          {actionBusyId === alert.raw.id ? "…" : "ACK"}
                        </button>
                      )}

                      {alert.status !== "resolved" && (
                        <button
                          type="button"
                          disabled={!!actionBusyId}
                          onClick={async (e) => {
                            e.stopPropagation();
                            if (actionBusyId) return;
                            const id = alert.raw.id;
                            const notes = window.prompt(
                              "Resolution notes (optional — leave blank for default):",
                              ""
                            );
                            if (notes === null) return;
                            setActionBusyId(id);
                            try {
                              await resolveIncident(id, {
                                notes: notes.trim() || "Resolved from dashboard",
                              });
                            } finally {
                              setActionBusyId(null);
                            }
                          }}
                          className="px-2 py-1 rounded bg-green-500/15 text-green-200 border border-green-500/20 hover:bg-green-500/25 transition disabled:opacity-40 disabled:pointer-events-none"
                        >
                          {actionBusyId === alert.raw.id ? "…" : "RESOLVE"}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {evidenceAlert && (
        <div
          className="fixed inset-0 z-[300] flex items-center justify-center bg-black/75 p-4"
          onClick={() => setEvidenceAlert(null)}
          role="presentation"
        >
          <div
            className="max-w-4xl w-full max-h-[90vh] overflow-hidden flex flex-col rounded-2xl border border-white/15 bg-[#0a0b10] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Event evidence"
          >
            <div className="flex items-start justify-between gap-3 border-b border-white/10 px-4 py-3">
              <div className="min-w-0">
                <div className="text-[11px] font-mono text-cyan-200/90 truncate">
                  {String(evidenceAlert.type || "EVENT").toUpperCase()}
                  {evidenceAlert.raw?.event_type
                    ? ` · ${evidenceAlert.raw.event_type}`
                    : ""}
                </div>
                <div className="text-xs text-white/70 mt-1 break-words">{evidenceAlert.message}</div>
                <div className="text-[10px] font-mono text-white/40 mt-1">
                  {formatDateTime(evidenceAlert.timestamp)}
                </div>
              </div>
              <button
                type="button"
                className="shrink-0 rounded-lg border border-white/15 px-3 py-1.5 text-[11px] font-mono text-white/80 hover:bg-white/10"
                onClick={() => setEvidenceAlert(null)}
              >
                Close
              </button>
            </div>
            <div className="flex-1 overflow-auto p-4 min-h-[12rem] flex flex-col items-center justify-center gap-4">
              {!getSnapshotPathFromAlert(evidenceAlert) && (
                <p className="text-sm text-white/50 font-mono text-center">No snapshot stored for this event.</p>
              )}
              {getSnapshotPathFromAlert(evidenceAlert) && evidenceModalUrl && !evidenceImgFailed && (
                <img
                  src={evidenceModalUrl}
                  alt="Event evidence"
                  className="max-w-full max-h-[60vh] object-contain rounded-lg ring-1 ring-white/10"
                  onError={() => setEvidenceImgFailed(true)}
                />
              )}
              {getSnapshotPathFromAlert(evidenceAlert) && evidenceModalUrl && evidenceImgFailed && (
                <p className="text-sm text-amber-200/90 font-mono text-center px-2">
                  Could not load image. Check that the PoC API is running and the file exists under{" "}
                  <span className="text-white/60">/evidence</span>.
                </p>
              )}
              {getSnapshotPathFromAlert(evidenceAlert) && !evidenceModalUrl && (
                <p className="text-sm text-white/50 font-mono text-center">Could not build image URL from path.</p>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-white/10 px-4 py-3">
              <button
                type="button"
                className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 text-[11px] font-mono text-cyan-100 hover:bg-cyan-500/20"
                onClick={() => {
                  focusTwinFromAlert(evidenceAlert);
                  setEvidenceAlert(null);
                }}
              >
                Focus on twin
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Footer */}
      <div className="mt-2 pt-2 border-t border-white/10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <span className="text-green-400">$</span>
          <span className="text-white/50">monitoring</span>
          <span className="w-2 h-4 bg-green-400 animate-terminal-blink" />
        </div>

        <div className="text-[10px] font-mono text-white/35">
          {paused
            ? (sourceMode === "incidents" ? "INCIDENT VIEW PAUSED" : "FEED PAUSED")
            : (sourceMode === "incidents" ? "INCIDENT WORKFLOW LIVE" : "FEED LIVE")}
        </div>
      </div>
    </div>
  );
}
