# Helpers: normalized floor map rect -> twin XZ bounds (axis-aligned box).
from __future__ import annotations

from typing import Any, Dict, Optional

DEFAULT_TWIN_EXTENT: Dict[str, float] = {
    "x_min": -25.0,
    "x_max": 25.0,
    "z_min": -25.0,
    "z_max": 25.0,
}


def merged_extent(warehouse) -> Dict[str, float]:
    """Warehouse.twin_map_extent merged over DEFAULT_TWIN_EXTENT."""
    out = dict(DEFAULT_TWIN_EXTENT)
    raw = getattr(warehouse, "twin_map_extent", None) or {}
    if not isinstance(raw, dict):
        return out
    for k in DEFAULT_TWIN_EXTENT:
        if k not in raw:
            continue
        try:
            out[k] = float(raw[k])
        except (TypeError, ValueError):
            pass
    return out


def validate_rect_shape(shape: Any) -> Optional[str]:
    if not isinstance(shape, dict):
        return "shape must be an object"
    for k in ("x1", "y1", "x2", "y2"):
        if k not in shape:
            return f"rect shape missing {k}"
    return None


def bounds_from_rect_shape(shape: Dict[str, Any], extent: Dict[str, float]) -> Optional[Dict[str, float]]:
    """
    Normalized image coords: x in [0,1] -> twin X; y in [0,1] with 0 at top -> twin Z
    (top of image = larger z / far side).
    """
    err = validate_rect_shape(shape)
    if err:
        return None
    try:
        x1 = float(shape["x1"])
        y1 = float(shape["y1"])
        x2 = float(shape["x2"])
        y2 = float(shape["y2"])
    except (TypeError, ValueError):
        return None

    nx1, nx2 = min(x1, x2), max(x1, x2)
    ny1, ny2 = min(y1, y2), max(y1, y2)

    xw = extent["x_max"] - extent["x_min"]
    zw = extent["z_max"] - extent["z_min"]
    if xw <= 0 or zw <= 0:
        return None

    x_min = extent["x_min"] + nx1 * xw
    x_max = extent["x_min"] + nx2 * xw
    z_near = extent["z_min"] + (1.0 - ny2) * zw
    z_far = extent["z_min"] + (1.0 - ny1) * zw
    z_lo, z_hi = min(z_near, z_far), max(z_near, z_far)

    if x_max <= x_min or z_hi <= z_lo:
        return None

    return {"x_min": x_min, "x_max": x_max, "z_min": z_lo, "z_max": z_hi}


def normalize_bounds(b: Any) -> Optional[Dict[str, float]]:
    if not isinstance(b, dict):
        return None
    try:
        x_min = float(b["x_min"])
        x_max = float(b["x_max"])
        z_min = float(b["z_min"])
        z_max = float(b["z_max"])
    except (KeyError, TypeError, ValueError):
        return None
    if x_max <= x_min or z_max <= z_min:
        return None
    return {"x_min": x_min, "x_max": x_max, "z_min": z_min, "z_max": z_max}
