import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useWarehouseStore from "../store/warehouseStore";

function clamp01(x) {
  return Math.max(0, Math.min(1, Number(x)));
}

/** Letterboxed image inner rect (same idea as ZoneEditorOverlay). */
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

/** Full container = 0–1 plane when there is no background image. */
function useGridPlaneRect(containerRef) {
  const [rect, setRect] = useState(null);

  const measure = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const cw = el.clientWidth;
    const ch = el.clientHeight;
    setRect({ left: 0, top: 0, w: cw, h: ch, cw, ch });
  }, [containerRef]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    measure();
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure, containerRef]);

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

function pointInNormRect(nx, ny, shape) {
  if (!shape || shape.x1 == null) return false;
  const x1 = Math.min(Number(shape.x1), Number(shape.x2));
  const x2 = Math.max(Number(shape.x1), Number(shape.x2));
  const y1 = Math.min(Number(shape.y1), Number(shape.y2));
  const y2 = Math.max(Number(shape.y1), Number(shape.y2));
  return nx >= x1 && nx <= x2 && ny >= y1 && ny <= y2;
}

function isValidRectShape(s) {
  if (!s || s.x1 == null) return false;
  const w = Math.abs(Number(s.x2) - Number(s.x1));
  const h = Math.abs(Number(s.y2) - Number(s.y1));
  return w >= 0.002 && h >= 0.002;
}

/**
 * Visual 2D floor plan: draw normalized rectangles, name each area (match Camera.area in Django).
 * Shapes are stored on the server and drive 3D twin spawn bounds.
 */
export default function TwinFloorMapEditor({ warehouseId, onClose }) {
  const containerRef = useRef(null);
  const imgRef = useRef(null);
  const ignoreNextPlaneClickRef = useRef(false);

  const twinFloorAreas = useWarehouseStore((s) => s.twinFloorAreas);
  const twinFloorImageUrl = useWarehouseStore((s) => s.twinFloorImageUrl);
  const twinMapExtent = useWarehouseStore((s) => s.twinMapExtent);
  const cams = useWarehouseStore((s) => s.cams);
  const fetchTwinFloorLayout = useWarehouseStore((s) => s.fetchTwinFloorLayout);
  const saveTwinFloorArea = useWarehouseStore((s) => s.saveTwinFloorArea);
  const deleteTwinFloorArea = useWarehouseStore((s) => s.deleteTwinFloorArea);

  const [mode, setMode] = useState("idle"); // idle | draw
  const [rectDrag, setRectDrag] = useState(null);
  const [draftShape, setDraftShape] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [areaName, setAreaName] = useState("");
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [err, setErr] = useState(null);
  const [imageFailed, setImageFailed] = useState(false);

  const hasImage = Boolean(twinFloorImageUrl && String(twinFloorImageUrl).trim()) && !imageFailed;
  const crImage = useImageContentRect(imgRef, containerRef);
  const crGrid = useGridPlaneRect(containerRef);
  const cr = hasImage ? crImage : crGrid;

  useEffect(() => {
    fetchTwinFloorLayout();
  }, [fetchTwinFloorLayout]);

  useEffect(() => {
    setImageFailed(false);
  }, [twinFloorImageUrl]);

  const selectedArea = useMemo(
    () => twinFloorAreas.find((a) => a.id === selectedId) || null,
    [twinFloorAreas, selectedId]
  );

  useEffect(() => {
    if (!selectedId) return;
    const a = twinFloorAreas.find((x) => x.id === selectedId);
    if (a) {
      setAreaName(a.name || "");
      setDraftShape(null);
    }
  }, [selectedId, twinFloorAreas]);

  const areaNameSuggestions = useMemo(() => {
    const s = new Set();
    for (const c of cams || []) {
      const a = String(c.area || "").trim();
      if (a) s.add(a);
    }
    return [...s].sort();
  }, [cams]);

  const onPointerDownDraw = (e) => {
    if (!cr || mode !== "draw") return;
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
      setMode("idle");
      if (Math.abs(x2 - x1) >= 0.002 && Math.abs(y2 - y1) >= 0.002) {
        ignoreNextPlaneClickRef.current = true;
        setDraftShape({ x1, y1, x2, y2 });
        setSelectedId(null);
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const onPlaneClick = (e) => {
    if (!cr || mode !== "idle") return;
    if (ignoreNextPlaneClickRef.current) {
      ignoreNextPlaneClickRef.current = false;
      return;
    }
    const el = containerRef.current;
    if (!el) return;
    const [nx, ny] = clientToNorm(e.clientX, e.clientY, el, cr);
    for (let i = twinFloorAreas.length - 1; i >= 0; i--) {
      const a = twinFloorAreas[i];
      const sh = a.map_shape;
      if (pointInNormRect(nx, ny, sh)) {
        setSelectedId(a.id);
        setDraftShape(null);
        return;
      }
    }
    setSelectedId(null);
  };

  const shapeToPersist = useMemo(() => {
    if (draftShape && isValidRectShape(draftShape)) return draftShape;
    if (selectedId && selectedArea?.map_shape && isValidRectShape(selectedArea.map_shape)) {
      return selectedArea.map_shape;
    }
    return null;
  }, [draftShape, selectedId, selectedArea]);

  const handleSave = async () => {
    if (!warehouseId) {
      setErr("Set VITE_WAREHOUSE_ID for this app.");
      return;
    }
    const name = areaName.trim();
    if (!name) {
      setErr("Enter an area name (should match camera “area” in Django).");
      return;
    }
    if (!shapeToPersist) {
      setErr("Draw a rectangle on the map or select an area that already has a shape.");
      return;
    }
    setSaving(true);
    setErr(null);
    try {
      const res = await saveTwinFloorArea({
        name,
        map_shape: shapeToPersist,
        area_id: selectedId || undefined,
      });
      if (!res.ok) throw new Error(res.error || "save failed");
      setDraftShape(null);
      if (res.area?.id) setSelectedId(res.area.id);
    } catch (ex) {
      setErr(String(ex.message || ex));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedId) return;
    if (!window.confirm("Remove this floor area from the twin map?")) return;
    setDeletingId(selectedId);
    setErr(null);
    try {
      const res = await deleteTwinFloorArea(selectedId);
      if (!res.ok) throw new Error(res.error || "delete failed");
      setSelectedId(null);
      setAreaName("");
      setDraftShape(null);
    } catch (ex) {
      setErr(String(ex.message || ex));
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

  const cw = cr?.cw || 1;
  const ch = cr?.ch || 1;

  const extentLabel = twinMapExtent
    ? `X [${Number(twinMapExtent.x_min).toFixed(0)}…${Number(twinMapExtent.x_max).toFixed(0)}] · Z [${Number(
        twinMapExtent.z_min
      ).toFixed(0)}…${Number(twinMapExtent.z_max).toFixed(0)}]`
    : "default ±25 m";

  return (
    <div className="fixed inset-0 z-[200] flex flex-col bg-[#07080d]/95 backdrop-blur-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
        <div>
          <div className="text-sm font-semibold text-white/90">2D floor map → 3D twin</div>
          <div className="text-xs text-white/45">
            Draw rectangles on the plan (0–1 normalized). Names should match each camera&apos;s <b>area</b> field so
            events spawn inside the right zone. Same mapping as 3D: <b>left → −X, right → +X, top of image → +Z, bottom
            → −Z</b>. World extent: {extentLabel}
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
        <div className="relative min-h-[300px] flex-1 overflow-hidden rounded-2xl border border-white/10 bg-[#0d1018]">
          <div
            ref={containerRef}
            className="relative flex h-full min-h-[280px] w-full items-center justify-center"
          >
            {hasImage ? (
              <img
                ref={imgRef}
                src={twinFloorImageUrl}
                alt="Floor plan"
                className="max-h-full max-w-full select-none"
                draggable={false}
                onError={() => setImageFailed(true)}
              />
            ) : (
              <div
                className="absolute inset-0 rounded-xl border border-cyan-500/20"
                style={{
                  backgroundImage: `
                    linear-gradient(rgba(0,255,255,0.06) 1px, transparent 1px),
                    linear-gradient(90deg, rgba(0,255,255,0.06) 1px, transparent 1px)
                  `,
                  backgroundSize: "32px 32px",
                  backgroundColor: "rgba(0,20,30,0.5)",
                }}
              />
            )}

            <svg
              className="pointer-events-none absolute inset-0 h-full w-full"
              width={cw}
              height={ch}
              viewBox={`0 0 ${cw} ${ch}`}
            >
              {twinFloorAreas.map((a) => {
                const sh = a.map_shape;
                if (!isValidRectShape(sh)) return null;
                const r = normRectToSvg(cr, sh);
                if (!r) return null;
                const sel = a.id === selectedId;
                return (
                  <rect
                    key={a.id}
                    x={r.x}
                    y={r.y}
                    width={r.width}
                    height={r.height}
                    fill={sel ? "rgba(0,255,200,0.12)" : "rgba(0,180,255,0.06)"}
                    stroke={sel ? "rgba(0,255,200,0.85)" : "rgba(0,200,255,0.45)"}
                    strokeWidth={sel ? 2.5 : 1.5}
                  />
                );
              })}
              {rectPreview && (
                <rect
                  x={rectPreview.x}
                  y={rectPreview.y}
                  width={rectPreview.width}
                  height={rectPreview.height}
                  fill="rgba(255,200,0,0.14)"
                  stroke="rgba(255,200,0,0.95)"
                  strokeWidth="2"
                />
              )}
            </svg>

            <div
              className={["absolute inset-0", mode === "draw" ? "cursor-crosshair" : "cursor-default"].join(" ")}
              style={{ pointerEvents: "auto" }}
              onMouseDown={mode === "draw" ? onPointerDownDraw : undefined}
              onClick={mode === "idle" ? onPlaneClick : undefined}
            />
          </div>
          {!hasImage && (
            <div className="pointer-events-none absolute bottom-2 left-3 text-[10px] text-white/35">
              {imageFailed
                ? "Floor image failed to load; using grid plane. Check twin_floor_image_url is browser-reachable."
                : "No floor image URL on warehouse - using a grid plane. Set twin_floor_image_url for a bitmap underlay."}
            </div>
          )}
        </div>

        <div className="flex w-full shrink-0 flex-col gap-3 lg:w-80">
          {err && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-100">
              {err}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setMode("draw");
                setErr(null);
              }}
              className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-xs font-medium text-cyan-100 hover:bg-cyan-500/15"
            >
              Draw new rectangle
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("idle");
                setRectDrag(null);
              }}
              className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white/70 hover:bg-white/10"
            >
              Select mode
            </button>
          </div>

          <div className="space-y-2">
            <label className="text-xs text-white/50">Area name (match camera area)</label>
            <input
              list="twin-floor-area-names"
              value={areaName}
              onChange={(e) => setAreaName(e.target.value)}
              placeholder="e.g. Dock A"
              className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white/90 outline-none placeholder:text-white/25"
            />
            <datalist id="twin-floor-area-names">
              {areaNameSuggestions.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </div>

          <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 text-[11px] text-white/50">
            {selectedId ? (
              <span>
                Editing <b className="text-white/80">{selectedArea?.name || "—"}</b>. Draw a new rectangle to replace
                its shape, or change the name and save.
              </span>
            ) : draftShape ? (
              <span>New shape ready — set the name and click Save to create a twin zone.</span>
            ) : (
              <span>Click an existing rectangle to edit, or use Draw then Save.</span>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={saving || !warehouseId}
              onClick={handleSave}
              className="rounded-xl border border-white/15 bg-white/10 px-4 py-2 text-sm text-white/90 hover:bg-white/15 disabled:opacity-40"
            >
              {saving ? "Saving…" : "Save area"}
            </button>
            <button
              type="button"
              disabled={!selectedId || deletingId}
              onClick={handleDelete}
              className="rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-2 text-sm text-red-100 hover:bg-red-500/15 disabled:opacity-40"
            >
              {deletingId ? "…" : "Delete"}
            </button>
          </div>

          <div className="max-h-48 space-y-1 overflow-y-auto rounded-xl border border-white/10 bg-black/30 p-2">
            <div className="text-[10px] uppercase tracking-wide text-white/35">Areas ({twinFloorAreas.length})</div>
            {twinFloorAreas.length === 0 && (
              <div className="text-xs text-white/35">None yet — draw and save.</div>
            )}
            {twinFloorAreas.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => {
                  setSelectedId(a.id);
                  setDraftShape(null);
                }}
                className={[
                  "flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs",
                  a.id === selectedId ? "bg-white/10 text-white" : "text-white/60 hover:bg-white/5",
                ].join(" ")}
              >
                <span className="truncate font-medium">{a.name}</span>
                <span className="shrink-0 text-white/30">{a.id === selectedId ? "●" : ""}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
