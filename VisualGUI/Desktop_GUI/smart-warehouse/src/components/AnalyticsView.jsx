import { useEffect, useMemo, useState } from "react";
import ReactECharts from "echarts-for-react";
import useWarehouseStore from "../store/warehouseStore";

function escapeHtml(s) {
  return String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function downloadTextFile({ filename, text, mime = "text/plain;charset=utf-8" }) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function isoStampForFilename(d = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(
    d.getMinutes()
  )}`;
}

function glassCard(cls = "") {
  return [
    "rounded-2xl border border-white/10 bg-black/30",
    "shadow-[0_0_0_1px_rgba(255,255,255,0.06),0_24px_80px_rgba(0,0,0,0.55)]",
    "backdrop-blur",
    cls,
  ].join(" ");
}

function fmt(n) {
  const x = Number(n || 0);
  return x.toLocaleString();
}

/** Format average seconds for MTTA / MTTR display */
function fmtDurationSec(sec) {
  if (sec == null || Number.isNaN(Number(sec))) return "—";
  const s = Number(sec);
  if (s < 60) return `${Math.round(s)}s`;
  if (s < 3600) return `${Math.round(s / 60)}m`;
  return `${(s / 3600).toFixed(1)}h`;
}

function fmtDeltaPct(pct) {
  if (pct == null) return "—";
  const p = Number(pct);
  if (p > 0) return `+${p}%`;
  return `${p}%`;
}

export default function AnalyticsView() {
  // FastAPI cams (optional: just for dropdown names)
  const cams = useWarehouseStore((s) => s.cams);
  const fetchCams = useWarehouseStore((s) => s.fetchCams);

  // Django analytics dashboard
  const djangoBase = useWarehouseStore((s) => s.djangoBase);
  const djangoConnected = useWarehouseStore((s) => s.djangoConnected);
  const dashboard = useWarehouseStore((s) => s.analyticsDashboard);
  const analyticsError = useWarehouseStore((s) => s.analyticsError);
  const fetchAnalyticsDashboard = useWarehouseStore((s) => s.fetchAnalyticsDashboard);
  const djangoJsonFetch = useWarehouseStore((s) => s.djangoJsonFetch);

  // UI filters
  const [range, setRange] = useState("15m"); // "15m" | "60m" | "24h"
  const [camFilter, setCamFilter] = useState("all"); // MUST be UUID or "all"
  const [exportRange, setExportRange] = useState("24h"); // 24h | 7d | 30d
  const [exporting, setExporting] = useState(false);

  // initial load
  useEffect(() => {
    fetchCams(); // optional, for camera names (but beware IDs mismatch)
  }, [fetchCams]);

  // dashboard fetch on filter change
  useEffect(() => {
    fetchAnalyticsDashboard({ range, cam_id: camFilter });
  }, [fetchAnalyticsDashboard, range, camFilter]);

  // refresh cadence
  useEffect(() => {
    const i = setInterval(() => {
      fetchAnalyticsDashboard({ range, cam_id: camFilter });
    }, 5000);
    return () => clearInterval(i);
  }, [fetchAnalyticsDashboard, range, camFilter]);

    const kpis = dashboard?.kpis || {};
  const series = dashboard?.series?.timeseries || [];
  const pieByType = dashboard?.series?.pie_by_type || [];
  const topCameras = dashboard?.series?.top_cameras || [];
  const comparison = dashboard?.comparison || {};
  const workflowFunnel = dashboard?.workflow_funnel || {};
  const responseTimes = dashboard?.response_times || {};
  const chronicHotspots = dashboard?.chronic_hotspots || [];

  const chartBase = useMemo(
    () => ({
      textStyle: { fontFamily: "JetBrains Mono, monospace" },
      backgroundColor: "transparent",
      animationDuration: 700,
      animationEasing: "cubicOut",
    }),
    []
  );

  const optionCompliance = useMemo(() => {
    const compliance = Number(kpis?.compliance_score ?? 0);
    return {
      ...chartBase,
      series: [
        {
          type: "gauge",
          startAngle: 210,
          endAngle: -30,
          min: 0,
          max: 100,
          splitNumber: 10,
          axisLine: {
            lineStyle: {
              width: 16,
              color: [
                [0.5, "#FF0040"],
                [0.8, "#FFB000"],
                [1, "#00FF88"],
              ],
            },
          },
          pointer: { width: 4, length: "58%" },
          axisTick: { distance: -16, length: 6, lineStyle: { color: "rgba(255,255,255,0.25)", width: 1 } },
          splitLine: { distance: -16, length: 14, lineStyle: { color: "rgba(255,255,255,0.25)", width: 2 } },
          axisLabel: { color: "rgba(255,255,255,0.55)", distance: 24, fontSize: 10 },
          detail: {
            valueAnimation: true,
            formatter: "{value}%",
            color: "#FFFFFF",
            fontSize: 28,
            offsetCenter: [0, "18%"],
          },
          title: { show: false },
          data: [{ value: compliance }],
        },
      ],
    };
  }, [chartBase, kpis]);

  const optionTrend = useMemo(() => {
    const x = series.map((r) => {
      const d = new Date(r.t);

      if (range === "15m" || range === "60m") {
        return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      }

      if (range === "24h" || range === "7d") {
        return d.toLocaleString([], {
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        });
      }

      // 30d and longer
      return d.toLocaleDateString([], {
        month: "short",
        day: "numeric",
      });
    });

    const total = series.map((r) => Number(r.total || 0));
    const critical = series.map((r) => Number(r.critical || 0));
    const warning = series.map((r) => Number(r.warning || 0));

    return {
      ...chartBase,
      tooltip: { trigger: "axis" },
      grid: { left: 40, right: 20, top: 20, bottom: 35 },
      xAxis: {
        type: "category",
        data: x,
        axisLine: { lineStyle: { color: "rgba(255,255,255,0.14)" } },
        axisLabel: { color: "rgba(255,255,255,0.55)" },
      },
      yAxis: {
        type: "value",
        axisLine: { lineStyle: { color: "rgba(255,255,255,0.14)" } },
        splitLine: { lineStyle: { color: "rgba(255,255,255,0.08)" } },
        axisLabel: { color: "rgba(255,255,255,0.55)" },
      },
      series: [
        {
          name: "All",
          type: "line",
          smooth: true,
          showSymbol: false,
          lineStyle: { width: 2, color: "#00FFFF" },
          areaStyle: { opacity: 0.1, color: "#00FFFF" },
          data: total,
        },
        {
          name: "Critical",
          type: "line",
          smooth: true,
          showSymbol: false,
          lineStyle: { width: 2, color: "#FF0040" },
          areaStyle: { opacity: 0.06, color: "#FF0040" },
          data: critical,
        },
        {
          name: "Warning",
          type: "line",
          smooth: true,
          showSymbol: false,
          lineStyle: { width: 2, color: "#FFB000" },
          areaStyle: { opacity: 0.06, color: "#FFB000" },
          data: warning,
        },
      ],
    };
  }, [chartBase, series, range]);

  const optionPie = useMemo(() => {
    return {
      ...chartBase,
      tooltip: { trigger: "item" },
      series: [
        {
          name: "Incidents",
          type: "pie",
          radius: ["55%", "78%"],
          avoidLabelOverlap: true,
          itemStyle: { borderColor: "rgba(0,0,0,0.35)", borderWidth: 2 },
          label: { color: "rgba(255,255,255,0.75)", formatter: "{b}\n{d}%" },
          labelLine: { lineStyle: { color: "rgba(255,255,255,0.25)" } },
          data: pieByType,
        },
      ],
    };
  }, [chartBase, pieByType]);

  const optionTopCams = useMemo(() => {
    const labels = topCameras.map((c) => c.name || "—");
    const values = topCameras.map((c) => Number(c.count || 0));

    return {
      ...chartBase,
      tooltip: { trigger: "axis" },
      grid: { left: 120, right: 20, top: 15, bottom: 25 },
      xAxis: {
        type: "value",
        axisLine: { lineStyle: { color: "rgba(255,255,255,0.14)" } },
        splitLine: { lineStyle: { color: "rgba(255,255,255,0.08)" } },
        axisLabel: { color: "rgba(255,255,255,0.55)" },
      },
      yAxis: {
        type: "category",
        inverse: true,
        data: labels,
        axisLine: { lineStyle: { color: "rgba(255,255,255,0.14)" } },
        axisLabel: { color: "rgba(255,255,255,0.70)" },
      },
      series: [
        {
          name: "Incidents",
          type: "bar",
          data: values,
          barWidth: 12,
          itemStyle: { borderRadius: [10, 10, 10, 10], color: "#00FFFF", opacity: 0.85 },
          emphasis: { itemStyle: { opacity: 1 } },
        },
      ],
    };
  }, [chartBase, topCameras]);

  const optionFunnel = useMemo(() => {
    const n = Number(workflowFunnel?.new || 0);
    const a = Number(workflowFunnel?.acknowledged || 0);
    const r = Number(workflowFunnel?.resolved || 0);
    return {
      ...chartBase,
      tooltip: { trigger: "item", formatter: "{b}: {c}" },
      series: [
        {
          name: "Workflow",
          type: "funnel",
          left: "8%",
          top: 16,
          bottom: 16,
          width: "84%",
          min: 0,
          minSize: "0%",
          maxSize: "100%",
          sort: "descending",
          gap: 4,
          label: {
            show: true,
            position: "inside",
            color: "#fff",
            fontSize: 11,
            formatter: "{b}\n{c}",
          },
          itemStyle: {
            borderColor: "rgba(0,0,0,0.4)",
            borderWidth: 1,
          },
          data: [
            { value: n, name: "New", itemStyle: { color: "#FF0040" } },
            { value: a, name: "Acknowledged", itemStyle: { color: "#FFB000" } },
            { value: r, name: "Resolved", itemStyle: { color: "#00FF88" } },
          ],
        },
      ],
    };
  }, [chartBase, workflowFunnel]);

  const optionHotspots = useMemo(() => {
    const labels = chronicHotspots.map(
      (h) => `${h.camera_name || "—"} · ${String(h.event_type || "—").slice(0, 28)}`
    );
    const values = chronicHotspots.map((h) => Number(h.count || 0));
    return {
      ...chartBase,
      tooltip: { trigger: "axis" },
      grid: { left: 8, right: 28, top: 12, bottom: 8, containLabel: true },
      xAxis: {
        type: "value",
        axisLine: { lineStyle: { color: "rgba(255,255,255,0.14)" } },
        splitLine: { lineStyle: { color: "rgba(255,255,255,0.08)" } },
        axisLabel: { color: "rgba(255,255,255,0.55)" },
      },
      yAxis: {
        type: "category",
        inverse: true,
        data: labels,
        axisLine: { lineStyle: { color: "rgba(255,255,255,0.14)" } },
        axisLabel: { color: "rgba(255,255,255,0.65)", fontSize: 10 },
      },
      series: [
        {
          name: "Events",
          type: "bar",
          data: values,
          barWidth: 10,
          itemStyle: {
            borderRadius: [0, 8, 8, 0],
            color: {
              type: "linear",
              x: 0,
              y: 0,
              x2: 1,
              y2: 0,
              colorStops: [
                { offset: 0, color: "rgba(255,0,64,0.75)" },
                { offset: 1, color: "rgba(0,255,255,0.65)" },
              ],
            },
          },
        },
      ],
    };
  }, [chartBase, chronicHotspots]);

  const djangoBaseNice =
    (djangoBase || "").replace(/\/$/, "") ||
    (typeof window !== "undefined" ? window.location.origin : "");
  const exportBase = djangoBaseNice || "http://127.0.0.1:8000";

  async function exportReport() {
    setExporting(true);
    try {
      const wh =
        (typeof import.meta !== "undefined" &&
          import.meta.env &&
          import.meta.env.VITE_WAREHOUSE_ID) ||
        null;

      const qsDash = new URLSearchParams();
      qsDash.set("range", exportRange);
      qsDash.set("cam_id", camFilter || "all");
      if (wh) qsDash.set("warehouse_id", String(wh));

      const qsEvents = new URLSearchParams();
      qsEvents.set("range", exportRange);
      qsEvents.set("cam_id", camFilter || "all");
      qsEvents.set("limit", "5000");
      if (wh) qsEvents.set("warehouse_id", String(wh));

      const [dashRes, eventsRes] = await Promise.all([
        djangoJsonFetch(`/api/analytics/dashboard/?${qsDash.toString()}`, { method: "GET" }),
        djangoJsonFetch(`/api/analytics/events/?${qsEvents.toString()}`, { method: "GET" }),
      ]);

      if (!dashRes.ok) throw new Error(`dashboard ${dashRes.status}`);
      if (!eventsRes.ok) throw new Error(`events ${eventsRes.status}`);

      const dash = await dashRes.json();
      const evPayload = await eventsRes.json();
      const events = evPayload?.events || [];

      const generatedAt = new Date();
      const k = dash?.kpis || {};
      const pie = dash?.series?.pie_by_type || [];
      const top = dash?.series?.top_cameras || [];

      const badgeClass = (sev) => {
        const s = String(sev || "").toLowerCase();
        if (s === "critical" || s === "high") return "badge badge-critical";
        if (s === "medium" || s === "warning") return "badge badge-warning";
        return "badge badge-info";
      };

      const rowsHtml = events
        .slice(0, 300) // keep report readable
        .map((e) => {
          const ts = e?.event_ts || e?.created_at || "";
          const camName = e?.camera?.name || (e?.camera?.external_cam_id != null ? `Cam ${e.camera.external_cam_id}` : "—");
          const area = e?.camera?.area || "";
          const typ = e?.event_type || "";
          const sev = e?.severity || "info";
          const status = e?.status || "new";
          return `<tr>
            <td class="mono">${escapeHtml(ts)}</td>
            <td>${escapeHtml(camName)}</td>
            <td>${escapeHtml(area)}</td>
            <td class="mono">${escapeHtml(typ)}</td>
            <td><span class="${badgeClass(sev)}">${escapeHtml(String(sev).toUpperCase())}</span></td>
            <td><span class="badge badge-muted">${escapeHtml(String(status).toUpperCase())}</span></td>
          </tr>`;
        })
        .join("");

      const pieHtml = (pie || [])
        .slice(0, 12)
        .map((p) => {
          const name = p?.name ?? "—";
          const value = Number(p?.value ?? 0);
          const pct = Math.round((value / Math.max(1, Number(k?.events_total ?? 0))) * 100);
          return `<div class="row">
            <div class="label">${escapeHtml(name)}</div>
            <div class="bar"><div class="fill" style="width:${pct}%;"></div></div>
            <div class="value mono">${escapeHtml(value)} <span class="muted">(${pct}%)</span></div>
          </div>`;
        })
        .join("");

      const topHtml = (top || [])
        .slice(0, 8)
        .map((c) => {
          const name = c?.name || "—";
          const count = Number(c?.count || 0);
          return `<tr><td>${escapeHtml(name)}</td><td class="mono">${escapeHtml(count)}</td></tr>`;
        })
        .join("");

      const file = `AuraSafety_Report_${exportRange}_${isoStampForFilename(generatedAt)}.html`;

      const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>AuraSafety Report (${escapeHtml(exportRange)})</title>
  <style>
    :root{
      --bg:#07080d;
      --panel:rgba(0,0,0,0.38);
      --border:rgba(255,255,255,0.10);
      --text:rgba(255,255,255,0.90);
      --muted:rgba(255,255,255,0.55);
      --cyan:#00FFFF;
      --amber:#FFB000;
      --red:#FF0040;
      --green:#00FF88;
      --shadow: 0 24px 80px rgba(0,0,0,.55);
    }
    html,body{height:100%; background:var(--bg); color:var(--text); font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "JetBrains Mono", monospace;}
    body{margin:0;}
    .bg{
      position:fixed; inset:0; pointer-events:none;
      background:
        radial-gradient(circle_at_20%_10%,rgba(0,255,255,0.18),transparent 40%),
        radial-gradient(circle_at_80%_20%,rgba(255,176,0,0.12),transparent 45%),
        radial-gradient(circle_at_50%_90%,rgba(140,80,255,0.14),transparent 50%),
        linear-gradient(to_bottom,rgba(255,255,255,0.04),transparent 30%,rgba(0,0,0,0.6));
      opacity:.9;
    }
    .wrap{max-width:1100px; margin:0 auto; padding:28px 22px 60px;}
    .header{display:flex; align-items:flex-start; justify-content:space-between; gap:20px; padding:18px 18px; border:1px solid var(--border); background:var(--panel); border-radius:18px; box-shadow:var(--shadow); backdrop-filter: blur(10px);}
    .brand{font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Arial; letter-spacing:.08em; text-transform:uppercase; font-weight:900;}
    .brand span{color:var(--cyan);}
    .sub{color:var(--muted); font-size:12px; margin-top:6px; line-height:1.4}
    .meta{font-size:12px; color:var(--muted); text-align:right}
    .pill{display:inline-flex; align-items:center; gap:8px; border:1px solid var(--border); padding:6px 10px; border-radius:999px; background:rgba(255,255,255,0.04)}
    .dot{width:8px; height:8px; border-radius:999px; background:var(--cyan); box-shadow:0 0 10px rgba(0,255,255,.35)}
    .grid{display:grid; grid-template-columns: repeat(12, 1fr); gap:14px; margin-top:14px;}
    .card{border:1px solid var(--border); background:var(--panel); border-radius:18px; padding:14px; box-shadow:var(--shadow); backdrop-filter: blur(10px);}
    .kpi{grid-column: span 3;}
    .kpi .t{font-size:11px; color:var(--muted); text-transform:uppercase; letter-spacing:.2em}
    .kpi .v{font-family: ui-sans-serif, system-ui; font-size:28px; margin-top:8px; font-weight:800}
    .kpi .hint{margin-top:8px; font-size:11px; color:rgba(255,255,255,0.38)}
    .cyan{color:var(--cyan)} .amber{color:var(--amber)} .red{color:var(--red)} .green{color:var(--green)}
    .sectionTitle{font-family: ui-sans-serif, system-ui; font-weight:800; letter-spacing:.12em; text-transform:uppercase; font-size:12px; color:rgba(255,255,255,0.86)}
    .sectionSub{font-size:11px; color:rgba(255,255,255,0.45); margin-top:4px}
    .split{display:grid; grid-template-columns: 1.2fr .8fr; gap:14px;}
    .row{display:grid; grid-template-columns: 1fr 2fr auto; gap:10px; align-items:center; padding:8px 0; border-bottom:1px dashed rgba(255,255,255,0.10)}
    .row:last-child{border-bottom:none}
    .bar{height:8px; border-radius:999px; background:rgba(255,255,255,0.06); overflow:hidden}
    .fill{height:100%; background:linear-gradient(90deg, rgba(0,255,255,0.85), rgba(255,176,0,0.85)); box-shadow:0 0 18px rgba(0,255,255,.15)}
    table{width:100%; border-collapse:collapse; margin-top:10px;}
    th,td{padding:10px 10px; border-bottom:1px solid rgba(255,255,255,0.08); font-size:12px; vertical-align:top}
    th{color:rgba(255,255,255,0.65); text-transform:uppercase; letter-spacing:.14em; font-size:11px}
    .mono{font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "JetBrains Mono", monospace;}
    .muted{color:rgba(255,255,255,0.45)}
    .badge{display:inline-flex; align-items:center; padding:4px 8px; border-radius:999px; font-size:11px; border:1px solid rgba(255,255,255,0.12); background:rgba(255,255,255,0.04)}
    .badge-critical{border-color: rgba(255,0,64,0.35); background: rgba(255,0,64,0.10); color: rgba(255,220,230,0.95)}
    .badge-warning{border-color: rgba(255,176,0,0.35); background: rgba(255,176,0,0.10); color: rgba(255,242,214,0.95)}
    .badge-info{border-color: rgba(0,255,136,0.30); background: rgba(0,255,136,0.10); color: rgba(210,255,235,0.95)}
    .badge-muted{border-color: rgba(255,255,255,0.12); background: rgba(255,255,255,0.03); color: rgba(255,255,255,0.70)}
    .note{margin-top:10px; font-size:11px; color:rgba(255,255,255,0.45); line-height:1.5}
    @media print{
      .wrap{padding:0}
      .card,.header{box-shadow:none}
      a{color:inherit}
    }
  </style>
</head>
<body>
  <div class="bg"></div>
  <div class="wrap">
    <div class="header">
      <div>
        <div class="brand">Aura<span>Safety</span> Report</div>
        <div class="sub">
          Range: <b>${escapeHtml(exportRange)}</b> • Camera: <b>${escapeHtml(camFilter || "all")}</b><br/>
          Source: <span class="mono">${escapeHtml(exportBase)}</span>
        </div>
      </div>
      <div class="meta">
        <div class="pill"><span class="dot"></span> Generated</div>
        <div style="margin-top:8px" class="mono">${escapeHtml(generatedAt.toISOString())}</div>
      </div>
    </div>

    <div class="grid">
      <div class="card kpi">
        <div class="t">Events</div>
        <div class="v cyan">${escapeHtml(k?.events_total ?? 0)}</div>
        <div class="hint">Total findings in selected period</div>
      </div>
      <div class="card kpi">
        <div class="t">Critical</div>
        <div class="v red">${escapeHtml(k?.critical ?? 0)}</div>
        <div class="hint">High impact incidents</div>
      </div>
      <div class="card kpi">
        <div class="t">Warnings</div>
        <div class="v amber">${escapeHtml(k?.warning ?? 0)}</div>
        <div class="hint">Medium severity incidents</div>
      </div>
      <div class="card kpi">
        <div class="t">Compliance</div>
        <div class="v green">${escapeHtml(k?.compliance_score ?? 0)}%</div>
        <div class="hint">Executive score (weighted)</div>
      </div>
    </div>

    <div class="grid">
      <div class="card" style="grid-column: span 8;">
        <div class="sectionTitle">Incident mix</div>
        <div class="sectionSub">Top types by volume</div>
        <div style="margin-top:10px">${pieHtml || "<div class='muted'>No data.</div>"}</div>
      </div>

      <div class="card" style="grid-column: span 4;">
        <div class="sectionTitle">Top cameras</div>
        <div class="sectionSub">Highest incident counts</div>
        <table>
          <thead><tr><th>Camera</th><th style="text-align:right">Count</th></tr></thead>
          <tbody>
            ${topHtml || "<tr><td class='muted'>—</td><td class='mono' style='text-align:right'>0</td></tr>"}
          </tbody>
        </table>
      </div>
    </div>

    <div class="grid">
      <div class="card" style="grid-column: span 12;">
        <div class="sectionTitle">Findings (sample)</div>
        <div class="sectionSub">Showing the most recent ${escapeHtml(Math.min(300, events.length))} events</div>
        <table>
          <thead>
            <tr>
              <th style="width:220px;">Time</th>
              <th>Camera</th>
              <th>Area</th>
              <th>Type</th>
              <th style="width:120px;">Severity</th>
              <th style="width:140px;">Status</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml || "<tr><td colspan='6' class='muted'>No events found in this range.</td></tr>"}
          </tbody>
        </table>
        <div class="note">
          Tip: open this file in a browser and use <b>Print → Save as PDF</b> for a shareable PDF export.
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;

      downloadTextFile({ filename: file, text: html, mime: "text/html;charset=utf-8" });
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="min-h-0 w-full pb-8">
      {/* Header */}
      <div className={glassCard("mb-4 px-5 py-4 flex items-center justify-between")}>
        <div className="min-w-0">
          <div className="text-white/90 font-display font-bold tracking-widest text-lg">Executive Analytics</div>
          <div className="text-white/50 text-sm">DB analytics • {djangoBaseNice}</div>
          {!!analyticsError && (
            <div className="mt-1 text-xs text-red-300/80 font-mono truncate">Error: {analyticsError}</div>
          )}
        </div>

        <div className="flex items-center gap-3">
          <span
            className={[
              "inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs border font-mono",
              djangoConnected
                ? "bg-emerald-500/10 text-emerald-200 border-emerald-500/30"
                : "bg-red-500/10 text-red-200 border-red-500/30",
            ].join(" ")}
          >
            <span className={["h-2 w-2 rounded-full", djangoConnected ? "bg-emerald-400" : "bg-red-400"].join(" ")} />
            {djangoConnected ? "DJANGO LIVE" : "DJANGO OFFLINE"}
          </span>

          <select
            value={range}
            onChange={(e) => setRange(e.target.value)}
            className="rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-xs text-white/80 outline-none"
          >
            <option value="15m">Last 15 min</option>
            <option value="60m">Last 60 min</option>
            <option value="24h">Last 24 hr</option>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
          </select>

          {/* IMPORTANT:
              cam_id must be UUID for Django.
              For now we only allow "all" unless you provide UUIDs in this dropdown.
          */}
          <select
            value={camFilter}
            onChange={(e) => setCamFilter(e.target.value)}
            className="rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-xs text-white/80 outline-none"
          >
            <option value="all">All Cameras</option>
            {(cams || []).map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.name} • #{c.id}
              </option>
              ))}
          </select>

          <button
            onClick={() => fetchAnalyticsDashboard({ range, cam_id: camFilter })}
            className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-xs text-white/80 hover:bg-white/10"
          >
            Refresh
          </button>
        </div>
      </div>

      {/* Export */}
      <div className={glassCard("mb-4 px-5 py-4 flex items-center justify-between")}>
        <div className="min-w-0">
          <div className="text-white/90 font-display font-bold tracking-widest text-sm">Export report</div>
          <div className="text-white/45 text-xs font-mono">
            Generates a shareable HTML report (print to PDF if needed).
          </div>
        </div>
        <div className="flex items-center gap-3">
          <select
            value={exportRange}
            onChange={(e) => setExportRange(e.target.value)}
            className="rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-xs text-white/80 outline-none"
          >
            <option value="24h">Last 24 hours</option>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
          </select>
          <button
            onClick={exportReport}
            disabled={exporting}
            className={[
              "rounded-xl border border-white/10 px-4 py-2 text-xs text-white/85",
              exporting ? "bg-white/5 opacity-60" : "bg-white/5 hover:bg-white/10",
            ].join(" ")}
          >
            {exporting ? "Exporting…" : "Download report"}
          </button>
        </div>
      </div>

      {/* Prior-period comparison */}
      <div className={glassCard("mb-4 p-5")}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-sm font-display font-bold text-white/90 tracking-wider">VS PRIOR PERIOD</div>
            <div className="text-xs text-white/45 font-mono mt-1">
              Same length window immediately before this range •{" "}
              <span className="text-white/55">
                {comparison?.previous_from ? new Date(comparison.previous_from).toLocaleString() : "—"} →{" "}
                {comparison?.previous_to ? new Date(comparison.previous_to).toLocaleString() : "—"}
              </span>
            </div>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            {
              title: "Events",
              cur: comparison?.events_total?.current,
              prev: comparison?.events_total?.previous,
              pct: comparison?.events_total?.delta_pct,
              lowerIsBetter: true,
            },
            {
              title: "Critical",
              cur: comparison?.critical?.current,
              prev: comparison?.critical?.previous,
              pct: comparison?.critical?.delta_pct,
              lowerIsBetter: true,
            },
            {
              title: "Warnings",
              cur: comparison?.warning?.current,
              prev: comparison?.warning?.previous,
              pct: comparison?.warning?.delta_pct,
              lowerIsBetter: true,
            },
            {
              title: "Compliance",
              cur: comparison?.compliance_score?.current,
              prev: comparison?.compliance_score?.previous,
              pts: comparison?.compliance_score?.delta,
              lowerIsBetter: false,
              isScore: true,
            },
          ].map((row) => (
            <div
              key={row.title}
              className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-3"
            >
              <div className="text-[10px] text-white/45 font-mono uppercase tracking-widest">{row.title}</div>
              <div className="mt-1 flex items-baseline gap-2 flex-wrap">
                <span className="text-2xl font-display font-bold text-white/90">{fmt(row.cur)}</span>
                <span className="text-xs text-white/35 font-mono">was {fmt(row.prev)}</span>
              </div>
              {!row.isScore && (
                <div
                  className={[
                    "mt-1 text-xs font-mono",
                    row.pct == null
                      ? "text-white/35"
                      : row.lowerIsBetter
                        ? Number(row.pct) <= 0
                          ? "text-emerald-300/90"
                          : "text-rose-300/90"
                        : Number(row.pct) >= 0
                          ? "text-emerald-300/90"
                          : "text-rose-300/90",
                  ].join(" ")}
                >
                  {row.pct == null && Number(row.cur) > 0 && Number(row.prev) === 0
                    ? "vs prior: new activity"
                    : row.pct == null
                      ? "vs prior: —"
                      : `vs prior: ${fmtDeltaPct(row.pct)}`}
                </div>
              )}
              {row.isScore && (
                <div
                  className={[
                    "mt-1 text-xs font-mono",
                    Number(row.pts) >= 0 ? "text-emerald-300/90" : "text-rose-300/90",
                  ].join(" ")}
                >
                  Δ {row.pts != null ? `${row.pts > 0 ? "+" : ""}${row.pts} pts` : "—"}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-4">
        <div className={glassCard("p-4")}>
          <div className="text-xs text-white/50 font-mono">Events in range</div>
          <div className="mt-2 text-3xl font-display font-bold text-white/90">{fmt(kpis.events_total)}</div>
          <div className="mt-2 text-xs text-white/40">From Django dashboard</div>
        </div>

        <div className={glassCard("p-4")}>
          <div className="text-xs text-white/50 font-mono">Critical</div>
          <div className="mt-2 text-3xl font-display font-bold text-cyber-red">{fmt(kpis.critical)}</div>
          <div className="mt-2 text-xs text-white/40">High impact violations</div>
        </div>

        <div className={glassCard("p-4")}>
          <div className="text-xs text-white/50 font-mono">Top incident</div>
          <div className="mt-2 text-xl font-display font-bold text-white/90 truncate">{kpis?.top_type?.name || "—"}</div>
          <div className="mt-1 text-xs text-white/50">{fmt(kpis?.top_type?.count || 0)} events</div>
        </div>

        <div className={glassCard("p-4")}>
          <div className="text-xs text-white/50 font-mono">Top camera</div>
          <div className="mt-2 text-xl font-display font-bold text-white/90 truncate">{kpis?.top_camera?.name || "—"}</div>
          <div className="mt-1 text-xs text-white/50">{fmt(kpis?.top_camera?.count || 0)} events</div>
        </div>
      </div>

      {/* Charts grid */}
      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className={glassCard("p-4 xl:col-span-4")}>
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-display font-bold text-white/90 tracking-wider">COMPLIANCE</div>
              <div className="text-xs text-white/45 font-mono">From Django dashboard</div>
            </div>
            <div className="text-xs text-white/50 font-mono">range: {dashboard?.range || range}</div>
          </div>
          <div className="mt-2">
            <ReactECharts option={optionCompliance} style={{ height: 240 }} />
          </div>
        </div>

        <div className={glassCard("p-4 xl:col-span-8")}>
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-display font-bold text-white/90 tracking-wider">INCIDENT TREND</div>
              <div className="text-xs text-white/45 font-mono">Bucketed counts</div>
            </div>
            <div className="text-xs text-white/40 font-mono">All / Critical / Warning</div>
          </div>
          <div className="mt-2">
            <ReactECharts option={optionTrend} style={{ height: 260 }} />
          </div>
        </div>

        <div className={glassCard("p-4 xl:col-span-5")}>
          <div>
            <div className="text-sm font-display font-bold text-white/90 tracking-wider">INCIDENT MIX</div>
            <div className="text-xs text-white/45 font-mono">By type</div>
          </div>
          <div className="mt-2">
            <ReactECharts option={optionPie} style={{ height: 300 }} />
          </div>
        </div>

        <div className={glassCard("p-4 xl:col-span-7")}>
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-display font-bold text-white/90 tracking-wider">TOP CAMERAS</div>
              <div className="text-xs text-white/45 font-mono">Highest incident volume</div>
            </div>
            <div className="text-xs text-white/40 font-mono">Top list</div>
          </div>
          <div className="mt-2">
            <ReactECharts option={optionTopCams} style={{ height: 300 }} />
          </div>
        </div>

        <div className={glassCard("p-4 xl:col-span-5")}>
          <div>
            <div className="text-sm font-display font-bold text-white/90 tracking-wider">WORKFLOW FUNNEL</div>
            <div className="text-xs text-white/45 font-mono">New → acknowledged → resolved (this range)</div>
          </div>
          <div className="mt-2">
            <ReactECharts option={optionFunnel} style={{ height: 300 }} notMerge lazyUpdate />
          </div>
        </div>

        <div className={glassCard("p-4 xl:col-span-7")}>
          <div>
            <div className="text-sm font-display font-bold text-white/90 tracking-wider">RESPONSE TIMES</div>
            <div className="text-xs text-white/45 font-mono">
              Averages from event timestamp (sample capped at 10k rows)
            </div>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-white/10 bg-black/20 px-3 py-3">
              <div className="text-[10px] text-white/45 font-mono uppercase">MTTA</div>
              <div className="mt-1 text-xl font-display font-bold text-cyan-200/95">
                {fmtDurationSec(responseTimes?.mtta_sec)}
              </div>
              <div className="text-[10px] text-white/35 font-mono mt-1">
                event → acknowledge • n={fmt(responseTimes?.mtta_sample ?? 0)}
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-black/20 px-3 py-3">
              <div className="text-[10px] text-white/45 font-mono uppercase">MTTR</div>
              <div className="mt-1 text-xl font-display font-bold text-amber-200/95">
                {fmtDurationSec(responseTimes?.mttr_sec)}
              </div>
              <div className="text-[10px] text-white/35 font-mono mt-1">
                event → resolve • n={fmt(responseTimes?.mttr_sample ?? 0)}
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-black/20 px-3 py-3">
              <div className="text-[10px] text-white/45 font-mono uppercase">Ack → resolve</div>
              <div className="mt-1 text-xl font-display font-bold text-emerald-200/95">
                {fmtDurationSec(responseTimes?.ack_to_resolve_sec)}
              </div>
              <div className="text-[10px] text-white/35 font-mono mt-1">
                after acknowledged • n={fmt(responseTimes?.ack_to_resolve_sample ?? 0)}
              </div>
            </div>
          </div>
        </div>

        <div className={glassCard("p-4 xl:col-span-12")}>
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <div className="text-sm font-display font-bold text-white/90 tracking-wider">CHRONIC HOTSPOTS</div>
              <div className="text-xs text-white/45 font-mono">Camera × incident type (top recurring pairs)</div>
            </div>
            <div className="text-xs text-white/40 font-mono">Top 12</div>
          </div>
          <div className="mt-2">
            {chronicHotspots.length === 0 ? (
              <div className="text-xs text-white/40 font-mono py-8 text-center">No events in this range.</div>
            ) : (
              <ReactECharts option={optionHotspots} style={{ height: Math.max(280, chronicHotspots.length * 36) }} />
            )}
          </div>
        </div>
      </div>

      <div className="mt-4 text-xs text-white/35 font-mono">
        Source: Django DB endpoint <span className="text-white/50">/api/analytics/dashboard/</span>
      </div>
    </div>
  );
}