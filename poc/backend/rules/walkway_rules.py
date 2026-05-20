# rules/walkway_rules.py — authorized pedestrian corridor (foot must stay inside zone union)
from __future__ import annotations

from typing import Any, Dict, List, Tuple

from poc.backend.rules.zone_utils import (
    filter_authorized_walkway_zones,
    foot_point_bbox,
    is_foot_authorized_any,
)

# (x1,y1,x2,y2,conf,tid)
PersonDet = Tuple[int, int, int, int, float, int]


def evaluate_walkway_frame(
    people: List[PersonDet],
    zones: List[Dict[str, Any]],
    W: int,
    H: int,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """
    Returns:
      - violations: one entry per person currently outside all authorized regions
      - overlays: per-person {tid, ok, bbox, foot} for drawing
    """
    ws = filter_authorized_walkway_zones(zones)
    if not ws:
        return [], []

    violations: List[Dict[str, Any]] = []
    overlays: List[Dict[str, Any]] = []

    for (x1, y1, x2, y2, conf, tid) in people:
        if int(tid) < 0:
            continue
        fx, fy = foot_point_bbox(float(x1), float(y1), float(x2), float(y2))
        ok = is_foot_authorized_any(float(fx), float(fy), W, H, ws)
        overlays.append(
            {
                "tid": int(tid),
                "ok": bool(ok),
                "bbox": (int(x1), int(y1), int(x2), int(y2)),
                "foot": (int(fx), int(fy)),
            }
        )
        if not ok:
            violations.append(
                {
                    "person_id": int(tid),
                    "foot": (int(fx), int(fy)),
                    "bbox": (int(x1), int(y1), int(x2), int(y2)),
                }
            )

    return violations, overlays
