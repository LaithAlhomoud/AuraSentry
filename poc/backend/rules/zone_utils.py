from typing import Dict, Any, List, Optional, Tuple

import cv2
import numpy as np


def _rect_from_shape(shape: Dict[str, Any]) -> Optional[Tuple[float, float, float, float]]:
    # expects normalized {"x1","y1","x2","y2"}
    try:
        x1 = float(shape["x1"]); y1 = float(shape["y1"])
        x2 = float(shape["x2"]); y2 = float(shape["y2"])
        x1, x2 = (x1, x2) if x1 <= x2 else (x2, x1)
        y1, y2 = (y1, y2) if y1 <= y2 else (y2, y1)
        return (x1, y1, x2, y2)
    except Exception:
        return None


def point_in_norm_rect(cx_px: float, cy_px: float, W: int, H: int, rect_norm) -> bool:
    x1, y1, x2, y2 = rect_norm
    cx = cx_px / max(1, W)
    cy = cy_px / max(1, H)
    return (x1 <= cx <= x2) and (y1 <= cy <= y2)


def foot_point_bbox(x1: float, y1: float, x2: float, y2: float) -> Tuple[int, int]:
    """Bottom-center of person bbox (feet on floor in image)."""
    return int((x1 + x2) * 0.5), int(y2)


def filter_authorized_walkway_zones(zones: Optional[List[Dict[str, Any]]]) -> List[Dict[str, Any]]:
    """
    Regions where pedestrians *may* walk. Foot point must fall inside at least one
    (union). Outside all => violation.

    Django Zone.zone_type: authorized_walkway | walkway | pedestrian_walkway
    """
    out: List[Dict[str, Any]] = []
    for z in zones or []:
        zt = str(z.get("zone_type") or "").lower().strip()
        if zt in ("authorized_walkway", "walkway", "pedestrian_walkway"):
            out.append(z)
    return out


def shape_to_polygon_px(shape: Dict[str, Any], W: int, H: int) -> Optional[np.ndarray]:
    """
    shape.points: [[nx,ny], ...] normalized 0..1, or [{"x":..,"y":..}, ...]
    Returns Nx1x2 int32 contour for OpenCV.
    """
    raw = shape.get("points")
    if not raw:
        return None
    pts: List[List[int]] = []
    for p in raw:
        if isinstance(p, (list, tuple)) and len(p) >= 2:
            pts.append([int(float(p[0]) * W), int(float(p[1]) * H)])
        elif isinstance(p, dict):
            pts.append([int(float(p.get("x", 0)) * W), int(float(p.get("y", 0)) * H)])
    if len(pts) < 3:
        return None
    return np.array(pts, dtype=np.int32).reshape((-1, 1, 2))


def point_in_polygon_px(cx: float, cy: float, contour: np.ndarray) -> bool:
    if contour is None or len(contour) < 3:
        return False
    r = cv2.pointPolygonTest(contour.astype(np.float32), (float(cx), float(cy)), False)
    return r >= 0


def is_foot_inside_walkway_zone(cx_px: float, cy_px: float, W: int, H: int, zone_row: Dict[str, Any]) -> bool:
    """
    Geometry is inferred from `shape`: `points` => polygon; else normalized rect x1..y2.
    zone_type can be authorized_walkway (or walkway) with either rect or polygon shape.
    """
    sh = zone_row.get("shape") or {}
    if sh.get("points"):
        poly = shape_to_polygon_px(sh, W, H)
        return bool(poly is not None and point_in_polygon_px(cx_px, cy_px, poly))
    rect = _rect_from_shape(sh)
    return bool(rect and point_in_norm_rect(cx_px, cy_px, W, H, rect))


def is_foot_authorized_any(cx_px: float, cy_px: float, W: int, H: int, walkway_zones: List[Dict[str, Any]]) -> bool:
    for z in walkway_zones:
        if is_foot_inside_walkway_zone(cx_px, cy_px, W, H, z):
            return True
    return False


def pick_zone_rect_norm(zones, prefer_names=("Forklift", "Safety", "Zone")):
    """
    zones: list of dict rows from DB [{name, zone_type, shape, ...}]
    returns rect_norm tuple or None
    """
    if not zones:
        return None

    # Prefer zone names containing keywords
    for z in zones:
        name = str(z.get("name", "")).lower()
        if any(k.lower() in name for k in prefer_names):
            if str(z.get("zone_type", "rect")) == "rect":
                rect = _rect_from_shape(z.get("shape") or {})
                if rect:
                    return rect

    # else: first rect zone
    for z in zones:
        if str(z.get("zone_type", "rect")) == "rect":
            rect = _rect_from_shape(z.get("shape") or {})
            if rect:
                return rect

    return None
