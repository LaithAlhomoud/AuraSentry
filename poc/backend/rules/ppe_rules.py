# rules/ppe_rules.py
from typing import Dict, Any, List, Tuple, Optional

# Default canonical PPE keys -> label synonyms (can be overridden by config later)
DEFAULT_CANON: Dict[str, List[str]] = {
    "helmet": ["helmet", "Hard_hat"],
    "vest": ["safety-vest", "safety_vest", "vest", "Vest"],
    "gloves": ["gloves", "Gloves"],
    "shoes": ["shoes", "Safety_boots"],
    "mask": ["face-mask-medical", "face_mask_medical", "mask", "Mask"],
}

# Default vertical region ranges within the person's bbox (0=head, 1=feet)
DEFAULT_REGION_RANGES: Dict[str, Tuple[float, float]] = {
    "helmet": (0.00, 0.35),
    "mask":   (0.10, 0.60),
    "vest":   (0.25, 0.80),
    "gloves": (0.25, 0.85),
    "shoes":  (0.70, 1.00),
}

PersonDet = Tuple[int, int, int, int, float, int]          # x1,y1,x2,y2,score,tid
ItemDet   = Tuple[int, int, int, int, float, str, int]     # x1,y1,x2,y2,score,label,tid


def center_of_box(x1: int, y1: int, x2: int, y2: int) -> Tuple[int, int]:
    return (int((x1 + x2) * 0.5), int((y1 + y2) * 0.5))


def region_gate(
    item_key: str,
    cx: int,
    cy: int,
    person_box: PersonDet,
    region_ranges: Optional[Dict[str, Tuple[float, float]]] = None,
) -> bool:
    x1, y1, x2, y2, _score, _tid = person_box
    h = max(1, y2 - y1)
    ry = (cy - y1) / h

    rr = region_ranges or DEFAULT_REGION_RANGES
    if item_key in rr:
        lo, hi = rr[item_key]
        return (lo <= ry <= hi)

    # Unknown PPE key => no region gating
    return True


def compute_ppe_status_for_person(
    person: PersonDet,
    items: List[ItemDet],
    required: Dict[str, bool],
    canon: Optional[Dict[str, List[str]]] = None,
    region_ranges: Optional[Dict[str, Tuple[float, float]]] = None,
) -> Dict[str, Any]:
    """
    Returns dict:
      {
        "person_id": tid,
        "missing": [...],
        "ok": bool,
        "status": {k: bool},
        "bbox": {...},
      }
    """
    px1, py1, px2, py2, ps, ptid = person
    canon_map = canon or DEFAULT_CANON

    status = {k: False for k in required.keys()}

    for (x1, y1, x2, y2, score, label, _tid2) in items:
        cx, cy = center_of_box(x1, y1, x2, y2)

        # association: item center must be inside person bbox
        if not (px1 <= cx <= px2 and py1 <= cy <= py2):
            continue

        for k, synonyms in canon_map.items():
            if k not in status:
                continue
            if label in synonyms:
                if region_gate(k, cx, cy, person, region_ranges=region_ranges):
                    status[k] = True

    missing = [k for k, req in required.items() if req and not status.get(k, False)]
    ok_ppe = (len(missing) == 0)

    return {
        "person_id": int(ptid),
        "missing": missing,
        "ok": ok_ppe,
        "status": status,
        "bbox": {"x1": int(px1), "y1": int(py1), "x2": int(px2), "y2": int(py2)},
    }


def ppe_events_for_people(
    ts_video: float,
    people: List[PersonDet],
    items: List[ItemDet],
    required: Dict[str, bool],
    last_alert_t: Dict[int, float],
    entry_cooldown_s: float,
    canon: Optional[Dict[str, List[str]]] = None,
    region_ranges: Optional[Dict[str, Tuple[float, float]]] = None,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """
    Returns (per_person_results, events_to_emit)
    per_person_results: list of {person_id, ok, missing, status, bbox}
    events: [{t,type,person_id,missing,bbox,status}]
    """
    results: List[Dict[str, Any]] = []
    events: List[Dict[str, Any]] = []

    for person in people:
        res = compute_ppe_status_for_person(
            person=person,
            items=items,
            required=required,
            canon=canon,
            region_ranges=region_ranges,
        )
        results.append(res)

        if not res["ok"]:
            pid = int(res["person_id"])
            last = last_alert_t.get(pid, -1e9)
            if (ts_video - last) >= entry_cooldown_s:
                last_alert_t[pid] = ts_video
                events.append({
                    "t": ts_video,
                    "type": "ppe_missing",           # keep stable base type
                    "person_id": pid,
                    "missing": res["missing"],
                    "status": res["status"],
                    "bbox": res["bbox"],
                })

    return results, events
