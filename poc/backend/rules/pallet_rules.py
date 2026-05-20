# rules/pallet_rules.py
from typing import Dict, Any, List, Tuple, Set, Optional

PalletDet = Tuple[int, int, int, int, float, int, Tuple[int, int]]

def dist_px(a: Tuple[int, int], b: Tuple[int, int]) -> float:
    dx = a[0] - b[0]
    dy = a[1] - b[1]
    return (dx * dx + dy * dy) ** 0.5

def update_dwell_and_events(
    pallets: List[PalletDet],
    ts_video: float,
    last_pos: Dict[int, Tuple[int, int]],
    last_t: Dict[int, float],
    stationary_s: Dict[int, float],
    alerted: Set[int],
    stationary_eps_px: float,
    dwell_seconds: float,
    poc_time_multiplier: float = 1.0,
    forget_after_s: Optional[float] = None,   # NEW
) -> Tuple[Dict[int, float], List[Dict[str, Any]]]:
    """
    Updates dwell state in-place and returns:
      - dwell_by_id: tid -> dwell_seconds_now
      - new_events: list of pallet_dwell_exceeded events
    """

    dwell_by_id: Dict[int, float] = {}
    events: List[Dict[str, Any]] = []

    # Track which tids we saw this frame
    seen: Set[int] = set()

    for x1, y1, x2, y2, score, tid, (cx, cy) in pallets:
        if tid == -1:
            continue

        seen.add(tid)

        if tid in last_pos:
            dt = max(1e-6, ts_video - last_t.get(tid, ts_video))
            d = dist_px((cx, cy), last_pos[tid])

            if d <= stationary_eps_px:
                stationary_s[tid] = stationary_s.get(tid, 0.0) + dt * poc_time_multiplier
            else:
                # moved → new dwell session
                stationary_s[tid] = 0.0
                alerted.discard(tid)

        last_pos[tid] = (cx, cy)
        last_t[tid] = ts_video

        dwell = stationary_s.get(tid, 0.0)
        dwell_by_id[tid] = dwell

        if dwell >= dwell_seconds and tid not in alerted:
            alerted.add(tid)
            events.append({
                "t": ts_video,
                "type": "pallet_dwell_exceeded",
                "pallet_id": tid,
                "dwell_seconds": float(dwell),
                "threshold_seconds": float(dwell_seconds),
                "pos": {"cx": int(cx), "cy": int(cy)},
                "bbox": {"x1": int(x1), "y1": int(y1), "x2": int(x2), "y2": int(y2)},
            })

    # Forget unseen pallets (occlusion / tracker drop)
    if forget_after_s is not None:
        stale = []
        for tid, last_seen_t in list(last_t.items()):
            if tid in seen:
                continue
            if (ts_video - last_seen_t) >= float(forget_after_s):
                stale.append(tid)

        for tid in stale:
            last_t.pop(tid, None)
            last_pos.pop(tid, None)
            stationary_s.pop(tid, None)
            alerted.discard(tid)

    return dwell_by_id, events
