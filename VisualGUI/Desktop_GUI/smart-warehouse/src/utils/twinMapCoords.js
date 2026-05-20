/**
 * Twin floor plan ↔ 3D world XZ. Must stay aligned with Django
 * `warehouse.twin_layout.bounds_from_rect_shape` (normalized map coords, top of image = smaller ny = larger world Z).
 */

export const DEFAULT_TWIN_MAP_EXTENT = {
  x_min: -25,
  x_max: 25,
  z_min: -25,
  z_max: 25,
};

export function mergedMapExtent(raw) {
  const d = { ...DEFAULT_TWIN_MAP_EXTENT };
  if (!raw || typeof raw !== "object") return d;
  for (const k of ["x_min", "x_max", "z_min", "z_max"]) {
    const v = Number(raw[k]);
    if (Number.isFinite(v)) d[k] = v;
  }
  if (d.x_max <= d.x_min || d.z_max <= d.z_min) {
    return { ...DEFAULT_TWIN_MAP_EXTENT };
  }
  return d;
}

/** Normalized map UV: x right, y down (0 = top of floor image). Returns world XZ on the full warehouse extent. */
export function worldXZFromNormMapCoords(nx, ny, extent) {
  const ext = mergedMapExtent(extent);
  const xw = ext.x_max - ext.x_min;
  const zw = ext.z_max - ext.z_min;
  const u = Math.max(0, Math.min(1, Number(nx)));
  const v = Math.max(0, Math.min(1, Number(ny)));
  return {
    x: ext.x_min + u * xw,
    z: ext.z_min + (1 - v) * zw,
  };
}

export function extentCenterXZ(extent) {
  const e = mergedMapExtent(extent);
  return {
    x: (e.x_min + e.x_max) / 2,
    z: (e.z_min + e.z_max) / 2,
  };
}

export function extentSizeXZ(extent) {
  const e = mergedMapExtent(extent);
  return { width: e.x_max - e.x_min, depth: e.z_max - e.z_min };
}
