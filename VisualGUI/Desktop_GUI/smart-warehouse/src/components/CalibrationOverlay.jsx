import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useWarehouseStore from "../store/warehouseStore";

function clamp01(x) {
  return Math.max(0, Math.min(1, x));
}

function useImageContentRect(imgRef, containerRef) {
  const [rect, setRect] = useState(null);
  const measure = useCallback(() => {
    const img = imgRef.current;
    const el = containerRef.current;
    if (!img || !el) return;
    const cw = el.clientWidth;
    const ch = el.clientHeight;
    const containerBox = el.getBoundingClientRect();
    const imgBox = img.getBoundingClientRect();
    const left = Math.max(0, imgBox.left - containerBox.left);
    const top = Math.max(0, imgBox.top - containerBox.top);
    const w = Math.min(cw, imgBox.width || cw);
    const h = Math.min(ch, imgBox.height || ch);
    setRect({ left, top, w, h, cw, ch });
  }, [imgRef, containerRef]);
  useEffect(() => {
    const img = imgRef.current;
    const el = containerRef.current;
    if (!el) return;
    measure();
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    if (img) img.addEventListener("load", measure);
    return () => {
      ro.disconnect();
      if (img) img.removeEventListener("load", measure);
    };
  }, [measure, imgRef, containerRef]);
  return rect;
}

function clientToNorm(clientX, clientY, containerEl, cr) {
  if (!cr) return null;
  const r = containerEl.getBoundingClientRect();
  const x = clientX - r.left - cr.left;
  const y = clientY - r.top - cr.top;
  if (x < 0 || y < 0 || x > cr.w || y > cr.h) return null;
  return [clamp01(x / cr.w), clamp01(y / cr.h)];
}

export default function CalibrationOverlay({ cam, streamUrl, apiBase, warehouseId, onClose }) {
  const containerRef = useRef(null);
  const imgRef = useRef(null);
  const cr = useImageContentRect(imgRef, containerRef);
  const djangoJsonFetch = useWarehouseStore((s) => s.djangoJsonFetch);
  const [pts, setPts] = useState([]); // normalized [x,y], ordered clockwise
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState(null);
  const [widthM, setWidthM] = useState("12");
  const [depthM, setDepthM] = useState("18");
  const [maxSpeedMs, setMaxSpeedMs] = useState("3.0");
  const [currentConfig, setCurrentConfig] = useState(null);

  const baseApi = (apiBase || "").replace(/\/$/, "");

  const loadConfig = useCallback(async () => {
    if (!warehouseId) return;
    setLoading(true);
    setErr(null);
    try {
      const qs = new URLSearchParams({
        warehouse_id: String(warehouseId),
        external_cam_id: String(cam.id),
      });
      const res = await djangoJsonFetch(`/api/rule-config/?${qs.toString()}`, { method: "GET" });
      if (!res.ok) {
        const txt = await res.text().catch(() => "");
        let data = {};
        try {
          data = txt ? JSON.parse(txt) : {};
        } catch {
          data = {};
        }
        throw new Error(data?.detail || data?.error || `rule-config ${res.status}`);
      }
      const data = await res.json();
      const cfg = data?.config || {};
      setCurrentConfig(cfg);
      const prev = cfg?.forklift?.ground_plane?.image_points_px;
      if (Array.isArray(prev) && prev.length >= 4) {
        const iw = Number(cfg?.forklift?.ground_plane?.frame_w || imgRef.current?.naturalWidth || 0);
        const ih = Number(cfg?.forklift?.ground_plane?.frame_h || imgRef.current?.naturalHeight || 0);
        if (iw > 0 && ih > 0) {
          setPts(prev.slice(0, 4).map((p) => [clamp01(Number(p[0]) / iw), clamp01(Number(p[1]) / ih)]));
        }
      }
      const ms = cfg?.forklift?.max_speed_m_s;
      if (ms != null) setMaxSpeedMs(String(ms));
    } catch (e) {
      setErr(String(e?.message || e));
    } finally {
      setLoading(false);
    }
  }, [djangoJsonFetch, warehouseId, cam.id]);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const onClickImage = (e) => {
    if (!cr || pts.length >= 4) return;
    const n = clientToNorm(e.clientX, e.clientY, containerRef.current, cr);
    if (!n) {
      setErr("Click inside the actual image area (not the black letterbox margins).");
      return;
    }
    const [nx, ny] = n;
    setErr(null);
    setPts((p) => [...p, [nx, ny]]);
  };

  const svgPts = useMemo(() => {
    if (!cr || pts.length === 0) return "";
    return pts
      .map(([nx, ny]) => `${cr.left + nx * cr.w},${cr.top + ny * cr.h}`)
      .join(" ");
  }, [cr, pts]);

  const saveCalibration = async () => {
    if (!warehouseId) return;
    if (pts.length !== 4) {
      setErr("Please click exactly 4 points in clockwise order.");
      return;
    }
    const w = Number(widthM);
    const d = Number(depthM);
    if (!(w > 0) || !(d > 0)) {
      setErr("Width/depth must be positive meters.");
      return;
    }
    const img = imgRef.current;
    const frameW = Number(img?.naturalWidth || 0) || Math.round(cr?.w || 0);
    const frameH = Number(img?.naturalHeight || 0) || Math.round(cr?.h || 0);
    if (!(frameW > 0) || !(frameH > 0)) {
      setErr("Unable to read frame dimensions; wait for stream and try again.");
      return;
    }

    const imagePointsPx = pts.map(([nx, ny]) => [Math.round(nx * frameW), Math.round(ny * frameH)]);
    const worldPointsM = [
      [0, 0],
      [w, 0],
      [w, d],
      [0, d],
    ];
    const speedMs = Number(maxSpeedMs);

    setSaving(true);
    setErr(null);
    try {
      const patch = {
        forklift: {
          max_speed_m_s: Number.isFinite(speedMs) && speedMs > 0 ? speedMs : undefined,
          ground_plane: {
            image_points_px: imagePointsPx,
            world_points_m: worldPointsM,
            frame_w: frameW,
            frame_h: frameH,
          },
        },
      };
      const res = await djangoJsonFetch("/api/rule-config/save/", {
        method: "POST",
        body: JSON.stringify({
          warehouse_id: warehouseId,
          external_cam_id: cam.id,
          patch,
        }),
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => "");
        let data = {};
        try {
          data = txt ? JSON.parse(txt) : {};
        } catch {
          data = {};
        }
        throw new Error(data?.detail || data?.error || `save ${res.status}`);
      }
      await fetch(`${baseApi}/api/reload`, { method: "POST" });
      await loadConfig();
    } catch (e) {
      setErr(String(e?.message || e));
    } finally {
      setSaving(false);
    }
  };

  const cw = cr?.cw || 1;
  const ch = cr?.ch || 1;

  return (
    <div className="fixed inset-0 z-[210] flex flex-col bg-black/90">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div>
          <div className="text-sm font-semibold text-white/90">Ground-plane calibration</div>
          <div className="text-xs text-white/45">
            {cam.name} • click 4 floor corners clockwise: near-left, near-right, far-right, far-left
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-sm text-white/80 hover:bg-white/10"
        >
          Close
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 p-4 lg:flex-row">
        <div className="relative min-h-[300px] flex-1 overflow-hidden rounded-2xl border border-white/10 bg-black">
          <div ref={containerRef} className="relative flex h-full w-full items-center justify-center">
            <img ref={imgRef} src={streamUrl} alt="calibration" className="max-h-full max-w-full select-none" draggable={false} />
            <svg className="pointer-events-none absolute inset-0 h-full w-full" width={cw} height={ch} viewBox={`0 0 ${cw} ${ch}`}>
              {pts.length >= 2 && (
                <polyline points={svgPts} fill="none" stroke="rgba(255,200,0,0.95)" strokeWidth="2" />
              )}
              {pts.length === 4 && (
                <polygon points={svgPts} fill="rgba(255,200,0,0.1)" stroke="rgba(255,200,0,0.95)" strokeWidth="2" />
              )}
              {pts.map(([nx, ny], i) => {
                if (!cr) return null;
                const px = cr.left + nx * cr.w;
                const py = cr.top + ny * cr.h;
                return (
                  <g key={i}>
                    <circle cx={px} cy={py} r={6} fill="rgba(255,200,0,0.95)" />
                    <text x={px + 8} y={py - 8} fill="white" fontSize="12">
                      {i + 1}
                    </text>
                  </g>
                );
              })}
            </svg>
            <div className="absolute inset-0 cursor-crosshair" onClick={onClickImage} />
          </div>
        </div>
        <div className="w-full shrink-0 space-y-3 lg:w-96">
          {err && <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-100">{err}</div>}
          <div className="rounded-2xl border border-white/10 bg-white/5 p-3 text-xs text-white/65">
            <div className="font-semibold text-white/85">Instructions</div>
            <div className="mt-1">Pick 4 visible floor corners in clockwise order. Use the same physical rectangle measured below.</div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label className="text-xs text-white/50">Rectangle width (m)</label>
              <input value={widthM} onChange={(e) => setWidthM(e.target.value)} className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white/90 outline-none" />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-white/50">Rectangle depth (m)</label>
              <input value={depthM} onChange={(e) => setDepthM(e.target.value)} className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white/90 outline-none" />
            </div>
          </div>
          <div className="space-y-1">
            <label className="text-xs text-white/50">Max forklift speed (m/s)</label>
            <input value={maxSpeedMs} onChange={(e) => setMaxSpeedMs(e.target.value)} className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white/90 outline-none" />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setPts([])} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white/80">
              Clear points
            </button>
            <button type="button" onClick={loadConfig} disabled={loading} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white/80 disabled:opacity-50">
              {loading ? "Loading…" : "Reload saved"}
            </button>
          </div>
          <button
            type="button"
            disabled={saving || pts.length !== 4}
            onClick={saveCalibration}
            className="w-full rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-sm font-semibold text-emerald-100 hover:bg-emerald-500/25 disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save calibration & reload engine"}
          </button>
          <div className="rounded-2xl border border-white/10 bg-black/30 p-3">
            <div className="mb-1 text-xs font-semibold text-white/80">Current forklift config snapshot</div>
            <pre className="max-h-40 overflow-auto text-[10px] text-white/55">{JSON.stringify(currentConfig?.forklift || {}, null, 2)}</pre>
          </div>
        </div>
      </div>
    </div>
  );
}
