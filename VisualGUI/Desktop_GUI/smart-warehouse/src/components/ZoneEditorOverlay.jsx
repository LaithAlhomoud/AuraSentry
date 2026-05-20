import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useWarehouseStore from "../store/warehouseStore";

function clamp01(x) {
  return Math.max(0, Math.min(1, x));
}

/**
 * Inset rectangle of the actual image bitmap inside a container when using object-contain.
 */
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

    // Use the image element's actual rendered box.
    // This avoids MJPEG naturalWidth/Height timing mismatch.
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
  if (!cr) return [0, 0];
  const r = containerEl.getBoundingClientRect();
  const x = clientX - r.left - cr.left;
  const y = clientY - r.top - cr.top;
  return [clamp01(x / cr.w), clamp01(y / cr.h)];
}

function normRectToSvg(cr, shape) {
  if (!cr || !shape) return null;
  const x1 = Number(shape.x1);
  const y1 = Number(shape.y1);
  const x2 = Number(shape.x2);
  const y2 = Number(shape.y2);
  const px1 = cr.left + Math.min(x1, x2) * cr.w;
  const py1 = cr.top + Math.min(y1, y2) * cr.h;
  const px2 = cr.left + Math.max(x1, x2) * cr.w;
  const py2 = cr.top + Math.max(y1, y2) * cr.h;
  return { x: px1, y: py1, width: px2 - px1, height: py2 - py1 };
}

function normPolyToSvgPoints(cr, shape) {
  if (!cr || !shape?.points) return "";
  const pts = shape.points
    .map((p) => {
      let nx, ny;
      if (Array.isArray(p) && p.length >= 2) {
        nx = Number(p[0]);
        ny = Number(p[1]);
      } else if (p && typeof p === "object") {
        nx = Number(p.x);
        ny = Number(p.y);
      } else return null;
      const px = cr.left + nx * cr.w;
      const py = cr.top + ny * cr.h;
      return `${px},${py}`;
    })
    .filter(Boolean);
  return pts.join(" ");
}

/**
 * Full-screen overlay launched from Focus drawer: draw rect or polygon on live MJPEG, save normalized shape to Django.
 */
export default function ZoneEditorOverlay({
  cam,
  streamUrl,
  djangoBase,
  apiBase,
  warehouseId,
  onClose,
}) {
  const containerRef = useRef(null);
  const imgRef = useRef(null);
  const cr = useImageContentRect(imgRef, containerRef);

  const [zones, setZones] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [err, setErr] = useState(null);
  const [mode, setMode] = useState("idle"); // idle | rect | poly
  const [zoneName, setZoneName] = useState("Authorized walkway");
  const [zoneType, setZoneType] = useState("authorized_walkway");

  const [rectDrag, setRectDrag] = useState(null); // { ax, ay, bx, by } normalized
  const [polyPts, setPolyPts] = useState([]); // [[nx,ny],...]
  const [draftShape, setDraftShape] = useState(null);

  const baseDjango = (djangoBase || "").replace(/\/$/, "");
  const baseApi = (apiBase || "").replace(/\/$/, "");
  const djangoJsonFetch = useWarehouseStore((s) => s.djangoJsonFetch);

  const loadZones = useCallback(async () => {
    if (!warehouseId) {
      setErr("Set VITE_WAREHOUSE_ID in .env for your frontend build.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setErr(null);
    try {
      const qs = new URLSearchParams({
        warehouse_id: String(warehouseId),
        external_cam_id: String(cam.id),
      });
      const res = await djangoJsonFetch(`/api/zones/?${qs.toString()}`, { method: "GET" });
      if (!res.ok) throw new Error(`zones ${res.status}`);
      const data = await res.json();
      setZones(data.zones || []);
    } catch (e) {
      setErr(String(e.message || e));
    } finally {
      setLoading(false);
    }
  }, [djangoJsonFetch, warehouseId, cam.id]);

  useEffect(() => {
    loadZones();
  }, [loadZones]);

  const onPointerDownRect = (e) => {
    if (!cr || mode !== "rect") return;
    e.preventDefault();
    e.stopPropagation();
    const el = containerRef.current;
    if (!el) return;
    const [nx, ny] = clientToNorm(e.clientX, e.clientY, el, cr);
    let current = { ax: nx, ay: ny, bx: nx, by: ny };
    setRectDrag(current);

    const move = (ev) => {
      const [px, py] = clientToNorm(ev.clientX, ev.clientY, el, cr);
      current = { ...current, bx: px, by: py };
      setRectDrag({ ...current });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const { ax, ay, bx, by } = current;
      const x1 = Math.min(ax, bx);
      const y1 = Math.min(ay, by);
      const x2 = Math.max(ax, bx);
      const y2 = Math.max(ay, by);
      setRectDrag(null);
      if (Math.abs(x2 - x1) >= 0.002 && Math.abs(y2 - y1) >= 0.002) {
        setPolyPts([]);
        setDraftShape({ kind: "rect", shape: { x1, y1, x2, y2 } });
      }
      setMode("idle");
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const onContainerClick = (e) => {
    if (!cr || mode !== "poly") return;
    e.stopPropagation();
    const [nx, ny] = clientToNorm(e.clientX, e.clientY, containerRef.current, cr);
    setPolyPts((p) => [...p, [nx, ny]]);
  };

  const saveDraft = async () => {
    if (!draftShape || !warehouseId) return;
    setSaving(true);
    setErr(null);
    try {
      const body = {
        warehouse_id: warehouseId,
        external_cam_id: cam.id,
        name: zoneName.trim() || "Zone",
        zone_type: zoneType,
        shape: draftShape.shape,
      };
      const res = await djangoJsonFetch("/api/zones/save/", {
        method: "POST",
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const t = await res.text();
        throw new Error(t || `save ${res.status}`);
      }
      setDraftShape(null);
      await loadZones();
      await fetch(`${baseApi}/api/reload`, { method: "POST" });
    } catch (e) {
      setErr(String(e.message || e));
    } finally {
      setSaving(false);
    }
  };

  const deleteZone = async (zoneId) => {
    if (!warehouseId || !zoneId) return;
    if (!window.confirm("Remove this zone from the camera? The engine will reload.")) return;
    setDeletingId(zoneId);
    setErr(null);
    try {
      const res = await djangoJsonFetch(`/api/zones/${zoneId}/delete/`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const t = await res.text();
        throw new Error(t || `delete ${res.status}`);
      }
      await loadZones();
      await fetch(`${baseApi}/api/reload`, { method: "POST" });
    } catch (e) {
      setErr(String(e.message || e));
    } finally {
      setDeletingId(null);
    }
  };

  const rectPreview = useMemo(() => {
    if (!cr || !rectDrag) return null;
    const x1 = Math.min(rectDrag.ax, rectDrag.bx);
    const y1 = Math.min(rectDrag.ay, rectDrag.by);
    const x2 = Math.max(rectDrag.ax, rectDrag.bx);
    const y2 = Math.max(rectDrag.ay, rectDrag.by);
    return normRectToSvg(cr, { x1, y1, x2, y2 });
  }, [cr, rectDrag]);

  const polyPreviewPts = useMemo(() => {
    if (!cr || polyPts.length === 0) return "";
    const shape = { points: polyPts };
    return normPolyToSvgPoints(cr, shape);
  }, [cr, polyPts]);

  const commitPolygon = () => {
    if (polyPts.length < 3) return;
    setDraftShape({ kind: "polygon", shape: { points: polyPts.map(([a, b]) => [clamp01(a), clamp01(b)]) } });
    setPolyPts([]);
    setMode("idle");
  };

  const cw = cr?.cw || 1;
  const ch = cr?.ch || 1;

  return (
    <div className="fixed inset-0 z-[200] flex flex-col bg-black/90">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div>
          <div className="text-sm font-semibold text-white/90">Draw zone on camera</div>
          <div className="text-xs text-white/45">
            {cam.name} • ext #{cam.id} • coordinates saved normalized (0–1), matching the engine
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
        <div className="relative min-h-[280px] flex-1 overflow-hidden rounded-2xl border border-white/10 bg-black">
          <div ref={containerRef} className="relative flex h-full min-h-[260px] w-full items-center justify-center">
            <img
              ref={imgRef}
              src={streamUrl}
              alt="calibration"
              className="max-h-full max-w-full select-none"
              draggable={false}
            />
            <svg
              className="pointer-events-none absolute inset-0 h-full w-full"
              width={cw}
              height={ch}
              viewBox={`0 0 ${cw} ${ch}`}
            >
              {zones.map((z) => {
                const stroke =
                  String(z.zone_type || "").includes("walkway") ||
                  String(z.zone_type || "").includes("Walk")
                    ? "rgba(0,255,180,0.55)"
                    : "rgba(0,255,255,0.35)";
                if (z.shape?.points?.length) {
                  const pts = normPolyToSvgPoints(cr, z.shape);
                  if (!pts) return null;
                  return (
                    <polygon
                      key={z.id}
                      points={pts}
                      fill="rgba(0,255,180,0.06)"
                      stroke={stroke}
                      strokeWidth="2"
                    />
                  );
                }
                const r = normRectToSvg(cr, z.shape);
                if (!r) return null;
                return (
                  <rect
                    key={z.id}
                    x={r.x}
                    y={r.y}
                    width={r.width}
                    height={r.height}
                    fill="none"
                    stroke={stroke}
                    strokeWidth="2"
                  />
                );
              })}
              {rectPreview && (
                <rect
                  x={rectPreview.x}
                  y={rectPreview.y}
                  width={rectPreview.width}
                  height={rectPreview.height}
                  fill="rgba(255,200,0,0.12)"
                  stroke="rgba(255,200,0,0.9)"
                  strokeWidth="2"
                />
              )}
              {polyPreviewPts && (
                <polyline
                  points={polyPreviewPts}
                  fill="none"
                  stroke="rgba(255,200,0,0.95)"
                  strokeWidth="2"
                />
              )}
              {mode === "poly" &&
                polyPts.map(([nx, ny], i) => {
                  if (!cr) return null;
                  const px = cr.left + nx * cr.w;
                  const py = cr.top + ny * cr.h;
                  return <circle key={i} cx={px} cy={py} r={5} fill="rgba(255,200,0,0.95)" />;
                })}
            </svg>
            <div
              className={[
                "absolute inset-0",
                mode === "rect" ? "cursor-crosshair" : "",
                mode === "poly" ? "cursor-crosshair" : "",
              ].join(" ")}
              style={{ pointerEvents: mode === "idle" ? "none" : "auto" }}
              onMouseDown={onPointerDownRect}
              onClick={onContainerClick}
            />
          </div>
        </div>

        <div className="w-full shrink-0 space-y-3 lg:w-80">
          {err && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-100">
              {err}
            </div>
          )}

          <div className="rounded-2xl border border-white/10 bg-white/5 p-3 text-xs text-white/60">
            <b className="text-white/85">Tip:</b> Video uses <code className="text-cyan-200/90">object-contain</code> so
            the full frame is visible. Points are converted to normalized coordinates inside the letterboxed image area.
          </div>

          <div className="space-y-2">
            <label className="text-xs text-white/50">Zone name</label>
            <input
              value={zoneName}
              onChange={(e) => setZoneName(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white/90 outline-none"
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs text-white/50">Zone type</label>
            <select
              value={zoneType}
              onChange={(e) => setZoneType(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white/90 outline-none"
            >
              <option value="authorized_walkway">authorized_walkway (pedestrian corridor)</option>
            </select>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={mode !== "idle"}
              onClick={() => {
                setMode("rect");
                setDraftShape(null);
                setPolyPts([]);
              }}
              className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-100 disabled:opacity-40"
            >
              Draw rectangle
            </button>
            <button
              type="button"
              disabled={mode !== "idle"}
              onClick={() => {
                setMode("poly");
                setDraftShape(null);
                setPolyPts([]);
              }}
              className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-100 disabled:opacity-40"
            >
              Draw polygon
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("idle");
                setRectDrag(null);
                setPolyPts([]);
              }}
              className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white/80"
            >
              Cancel draw
            </button>
          </div>

          {mode === "poly" && (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={commitPolygon}
                disabled={polyPts.length < 3}
                className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100 disabled:opacity-40"
              >
                Close polygon ({polyPts.length} pts)
              </button>
              <button
                type="button"
                onClick={() => setPolyPts([])}
                className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white/80"
              >
                Clear points
              </button>
            </div>
          )}

          {draftShape && (
            <div className="rounded-2xl border border-white/10 bg-black/40 p-3">
              <div className="mb-2 text-xs font-semibold text-white/80">Preview (normalized)</div>
              <pre className="max-h-32 overflow-auto text-[10px] text-white/55">
                {JSON.stringify(draftShape.shape, null, 2)}
              </pre>
              <button
                type="button"
                disabled={saving}
                onClick={saveDraft}
                className="mt-3 w-full rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-sm font-semibold text-emerald-100 hover:bg-emerald-500/25 disabled:opacity-50"
              >
                {saving ? "Saving…" : "Save to Django & reload engine"}
              </button>
              <button
                type="button"
                onClick={() => setDraftShape(null)}
                className="mt-2 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white/70"
              >
                Discard draft
              </button>
            </div>
          )}

          <div className="rounded-2xl border border-white/10 bg-black/30 p-3">
            <div className="mb-2 text-xs font-semibold text-white/70">Saved zones {loading ? "(loading…)" : `(${zones.length})`}</div>
            <ul className="max-h-40 space-y-2 overflow-y-auto text-xs text-white/55">
              {zones.map((z) => (
                <li
                  key={z.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-white/5 bg-white/5 px-2 py-1.5"
                >
                  <div className="min-w-0 flex-1">
                    <span className="text-white/80">{z.name}</span>{" "}
                    <span className="text-white/35">• {z.zone_type}</span>
                  </div>
                  <button
                    type="button"
                    disabled={!!deletingId}
                    onClick={() => deleteZone(z.id)}
                    className="shrink-0 rounded-lg border border-red-500/25 bg-red-500/10 px-2 py-0.5 text-[11px] text-red-200/90 hover:bg-red-500/20 disabled:opacity-40"
                  >
                    {deletingId === z.id ? "…" : "Delete"}
                  </button>
                </li>
              ))}
              {!loading && zones.length === 0 && <li className="text-white/35">No zones yet.</li>}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
