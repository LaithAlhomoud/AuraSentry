# rules/forklift_rules.py
from typing import Dict, Any, List, Tuple, Optional, Set
import cv2
import numpy as np
from .types import ForkliftDet, PersonDet

# Types:
# ForkliftDet = (x1,y1,x2,y2,score,tid)
# PersonDet   = (x1,y1,x2,y2,score,tid)

def center_of_box(x1: int, y1: int, x2: int, y2: int) -> Tuple[int, int]:
    return (int((x1 + x2) * 0.5), int((y1 + y2) * 0.5))

def dist_px(a: Tuple[int, int], b: Tuple[int, int]) -> float:
    dx = a[0] - b[0]
    dy = a[1] - b[1]
    return (dx * dx + dy * dy) ** 0.5


def _box_iou(a, b) -> float:
    ax1, ay1, ax2, ay2 = a
    bx1, by1, bx2, by2 = b
    ix1, iy1 = max(ax1, bx1), max(ay1, by1)
    ix2, iy2 = min(ax2, bx2), min(ay2, by2)
    iw, ih = max(0, ix2 - ix1), max(0, iy2 - iy1)
    inter = float(iw * ih)
    if inter <= 0:
        return 0.0
    a_area = float(max(1, (ax2 - ax1) * (ay2 - ay1)))
    b_area = float(max(1, (bx2 - bx1) * (by2 - by1)))
    return inter / max(1e-6, (a_area + b_area - inter))


def _center_dist_ratio(fb, pb) -> float:
    fcx, fcy = center_of_box(*fb)
    pcx, pcy = center_of_box(*pb)
    fw = max(1, fb[2] - fb[0])
    fh = max(1, fb[3] - fb[1])
    diag = max(1.0, (fw * fw + fh * fh) ** 0.5)
    return dist_px((fcx, fcy), (pcx, pcy)) / diag


def _point_in_box(px: int, py: int, b) -> bool:
    return b[0] <= px <= b[2] and b[1] <= py <= b[3]


def build_ground_calibration(calib_cfg: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """
    Build calibration payload from either:
      - homography_px_to_m: 3x3 matrix
      - image_points_px + world_points_m: 4+ point pairs
    Returns None when invalid/missing.
    """
    if not isinstance(calib_cfg, dict):
        return None
    # Direct homography path.
    H = calib_cfg.get("homography_px_to_m")
    if isinstance(H, list):
        try:
            hm = np.array(H, dtype=np.float32)
            if hm.shape == (3, 3):
                return {"H": hm}
        except Exception:
            pass

    # 4-point (or more) correspondences path.
    img_pts = calib_cfg.get("image_points_px") or []
    wrd_pts = calib_cfg.get("world_points_m") or []
    if not (isinstance(img_pts, list) and isinstance(wrd_pts, list) and len(img_pts) >= 4 and len(wrd_pts) >= 4):
        return None
    n = min(len(img_pts), len(wrd_pts))
    try:
        src = np.array(img_pts[:n], dtype=np.float32).reshape(-1, 1, 2)
        dst = np.array(wrd_pts[:n], dtype=np.float32).reshape(-1, 1, 2)
        if n == 4:
            hm = cv2.getPerspectiveTransform(src.reshape(4, 2), dst.reshape(4, 2))
        else:
            hm, _ = cv2.findHomography(src, dst, method=0)
        if hm is None:
            return None
        return {"H": hm.astype(np.float32)}
    except Exception:
        return None


def project_point_to_ground_m(pt_px: Tuple[int, int], calib: Optional[Dict[str, Any]]) -> Optional[Tuple[float, float]]:
    if not calib or "H" not in calib:
        return None
    H = calib["H"]
    try:
        src = np.array([[[float(pt_px[0]), float(pt_px[1])]]], dtype=np.float32)
        dst = cv2.perspectiveTransform(src, H)
        return float(dst[0, 0, 0]), float(dst[0, 0, 1])
    except Exception:
        return None


def forklift_ground_points_m(
    forklifts: List[ForkliftDet],
    calib: Optional[Dict[str, Any]],
) -> Dict[int, Tuple[float, float]]:
    """
    Map forklift tid -> projected ground point in meters.
    Uses bottom-center of box for better contact with floor.
    """
    out: Dict[int, Tuple[float, float]] = {}
    if not calib:
        return out
    for x1, y1, x2, y2, score, tid in forklifts:
        if tid == -1:
            continue
        px = int((x1 + x2) * 0.5)
        py = int(y2)
        m = project_point_to_ground_m((px, py), calib)
        if m is not None:
            out[int(tid)] = m
    return out

def update_forklift_speeds(
    forklifts: List[ForkliftDet],
    ts_video: float,
    last_pos: Dict[int, Tuple[int, int]],
    last_t: Dict[int, float],
    speed_px_s: Dict[int, float],
    *,
    speed_m_s: Optional[Dict[int, float]] = None,
    ground_points_m: Optional[Dict[int, Tuple[float, float]]] = None,
    last_pos_m: Optional[Dict[int, Tuple[float, float]]] = None,
    last_t_m: Optional[Dict[int, float]] = None,
    meters_per_px: float = 0.0,
    smoothing_alpha: float = 0.35,
) -> None:
    """Updates speed maps in-place using per-track delta + lightweight smoothing."""
    a = max(0.0, min(1.0, float(smoothing_alpha)))
    for x1, y1, x2, y2, score, tid in forklifts:
        if tid == -1:
            continue
        cx, cy = center_of_box(x1, y1, x2, y2)
        if tid in last_pos:
            dt = max(1e-6, ts_video - last_t.get(tid, ts_video))
            d = dist_px((cx, cy), last_pos[tid])
            raw = d / dt
            prev = speed_px_s.get(tid, raw)
            filt = (a * raw) + ((1.0 - a) * prev)
            speed_px_s[tid] = filt
            # Prefer homography-projected ground speed if available.
            if speed_m_s is not None:
                gp = (ground_points_m or {}).get(int(tid)) if ground_points_m else None
                if gp is not None and last_pos_m is not None and last_t_m is not None:
                    if tid in last_pos_m:
                        dtm = max(1e-6, ts_video - last_t_m.get(tid, ts_video))
                        dxm = float(gp[0]) - float(last_pos_m[tid][0])
                        dym = float(gp[1]) - float(last_pos_m[tid][1])
                        raw_m = (dxm * dxm + dym * dym) ** 0.5 / dtm
                        prev_m = speed_m_s.get(tid, raw_m)
                        speed_m_s[tid] = (a * raw_m) + ((1.0 - a) * prev_m)
                    last_pos_m[tid] = gp
                    last_t_m[tid] = ts_video
                elif meters_per_px > 0:
                    speed_m_s[tid] = filt * float(meters_per_px)
        last_pos[tid] = (cx, cy)
        last_t[tid] = ts_video


def associate_forklift_drivers(
    ts_video: float,
    forklifts: List[ForkliftDet],
    persons: List[PersonDet],
    assoc_state: Dict[int, Dict[str, Any]],
    *,
    min_iou: float = 0.12,
    max_center_ratio: float = 0.5,
    ttl_s: float = 1.0,
) -> Tuple[Dict[int, int], Set[int]]:
    """
    Associate each forklift to its likely driver (person track id) using overlap + center proximity.
    Returns (forklift_to_driver, excluded_person_ids_for_proximity).
    """
    forklift_to_driver: Dict[int, int] = {}
    active_fork_ids = {int(f[-1]) for f in forklifts if int(f[-1]) != -1}

    # Match current frame.
    for fx1, fy1, fx2, fy2, fs, ftid in forklifts:
        if ftid == -1:
            continue
        fb = (int(fx1), int(fy1), int(fx2), int(fy2))
        best = None  # (score, person_tid, iou, cdr)
        for px1, py1, px2, py2, ps, ptid in persons:
            if ptid == -1:
                continue
            pb = (int(px1), int(py1), int(px2), int(py2))
            pcx, pcy = center_of_box(*pb)
            iou = _box_iou(fb, pb)
            cdr = _center_dist_ratio(fb, pb)
            centered = _point_in_box(pcx, pcy, fb)
            if not (iou >= min_iou or (cdr <= max_center_ratio and centered)):
                continue
            score = (iou * 2.0) + max(0.0, (1.0 - cdr))
            if best is None or score > best[0]:
                best = (score, int(ptid), float(iou), float(cdr))
        if best is not None:
            _, pid, iou, cdr = best
            assoc_state[int(ftid)] = {"person_id": pid, "last_seen": float(ts_video), "iou": iou, "cdr": cdr}

    # Build active map while respecting TTL.
    stale = []
    excluded: Set[int] = set()
    for ftid, st in assoc_state.items():
        if ftid not in active_fork_ids:
            stale.append(ftid)
            continue
        age = float(ts_video) - float(st.get("last_seen", 0.0))
        if age > float(ttl_s):
            stale.append(ftid)
            continue
        pid = int(st.get("person_id", -1))
        if pid != -1:
            forklift_to_driver[int(ftid)] = pid
            excluded.add(pid)
    for ftid in stale:
        assoc_state.pop(ftid, None)
    return forklift_to_driver, excluded

def proximity_events(
    ts_video: float,
    forklifts: List[ForkliftDet],
    persons: List[PersonDet],
    min_dist_fp: float,
    min_dist_ff: float,
    *,
    zone_rect_norm=None,
    frame_wh=None,   # (W,H)
    excluded_person_ids: Optional[Set[int]] = None,
) -> Tuple[List[Dict[str, Any]], List[Tuple[Tuple[int,int], Tuple[int,int]]]]:
    """
    Returns (events, lines_to_draw) where lines are ((x,y),(x,y)).
    """
    events: List[Dict[str, Any]] = []
    lines: List[Tuple[Tuple[int,int], Tuple[int,int]]] = []

    if zone_rect_norm and frame_wh:
        W, H = frame_wh

        def _in_zone(det):
            x1, y1, x2, y2, score, tid = det
            cx, cy = center_of_box(x1, y1, x2, y2)
            # import here to avoid circular
            from .zone_utils import point_in_norm_rect
            return point_in_norm_rect(cx, cy, W, H, zone_rect_norm)

        forklifts = [d for d in forklifts if _in_zone(d)]
        persons = [d for d in persons if _in_zone(d)]

    # forklift ↔ person
    excluded_person_ids = excluded_person_ids or set()
    for fx1, fy1, fx2, fy2, fs, ftid in forklifts:
        fcx, fcy = center_of_box(fx1, fy1, fx2, fy2)
        for px1, py1, px2, py2, ps, ptid in persons:
            if ptid in excluded_person_ids:
                continue
            pcx, pcy = center_of_box(px1, py1, px2, py2)
            d = dist_px((fcx, fcy), (pcx, pcy))
            if d < min_dist_fp:
                events.append({
                    "t": ts_video,
                    "type": "unsafe_proximity_forklift_person",
                    "forklift_id": ftid,
                    "person_id": ptid,
                    "distance_px": d,
                })
                lines.append(((fcx, fcy), (pcx, pcy)))

    # forklift ↔ forklift
    for i in range(len(forklifts)):
        ax1, ay1, ax2, ay2, ascore, atid = forklifts[i]
        ac = center_of_box(ax1, ay1, ax2, ay2)
        for j in range(i + 1, len(forklifts)):
            bx1, by1, bx2, by2, bscore, btid = forklifts[j]
            bc = center_of_box(bx1, by1, bx2, by2)
            d = dist_px(ac, bc)
            if d < min_dist_ff:
                events.append({
                    "t": ts_video,
                    "type": "unsafe_proximity_forklift_forklift",
                    "forklift_a": atid,
                    "forklift_b": btid,
                    "distance_px": d,
                })
                lines.append((ac, bc))

    return events, lines

def overspeed_events(
    ts_video: float,
    forklifts: List[ForkliftDet],
    speed_px_s: Dict[int, float],
    max_speed_px_s: float,
    *,
    speed_m_s: Optional[Dict[int, float]] = None,
    max_speed_m_s: Optional[float] = None,
    zone_rect_norm=None,
    frame_wh=None,
) -> List[Dict[str, Any]]:
    events: List[Dict[str, Any]] = []
    if zone_rect_norm and frame_wh:
        W, H = frame_wh
        from .zone_utils import point_in_norm_rect
        forklifts = [
            d for d in forklifts
            if point_in_norm_rect(center_of_box(d[0], d[1], d[2], d[3])[0],
                                  center_of_box(d[0], d[1], d[2], d[3])[1],
                                  W, H, zone_rect_norm)
        ]

    for x1, y1, x2, y2, score, tid in forklifts:
        sp_px = speed_px_s.get(tid, 0.0)
        sp_m = speed_m_s.get(tid, 0.0) if speed_m_s is not None else None
        is_over = False
        threshold = None
        if max_speed_m_s is not None and speed_m_s is not None:
            is_over = sp_m is not None and sp_m > float(max_speed_m_s)
            threshold = float(max_speed_m_s)
        else:
            is_over = sp_px > max_speed_px_s
            threshold = float(max_speed_px_s)
        if is_over:
            events.append({
                "t": ts_video,
                "type": "unsafe_speed",
                "forklift_id": tid,
                "speed_px_s": sp_px,
                "speed_m_s": sp_m,
                "threshold": threshold,
            })
    return events