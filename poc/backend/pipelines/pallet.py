import time
from typing import Dict, Any, List
import cv2

from ultralytics import YOLO
from .common import (
    ensure_dirs, save_json, denorm_zone, draw_zone,
    center_of_box, dist_px, make_writer, iter_tracks, point_in_zone
)

from poc.backend.rules.pallet_rules import update_dwell_and_events

def run_pallet_pipeline(
    video_path: str,
    out_dir: str,
    weights_path: str,   # PLACEHOLDER
    zone_norm: dict,
    conf: float = 0.3,
    iou: float = 0.5,
    imgsz: int = 640,
    device: str = "cpu",
    dwell_seconds: float = 15 * 60,      # real: 15 minutes
    stationary_eps_px: float = 8.0,      # moved less than this => stationary
    poc_time_multiplier: float = 1.0,    # set 60.0 to simulate "1 sec = 1 min"
):
    ensure_dirs(out_dir)

    model = YOLO(weights_path)
    names = {int(k): v for k, v in (getattr(model, "names", {}) or {}).items()}
    pallet_labels = set(["pallet"])

    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        raise RuntimeError(f"Could not open video: {video_path}")

    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    W = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    H = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))

    zone_px = denorm_zone(zone_norm, W, H)
    out_video = f"{out_dir}/annotated.mp4"
    writer = make_writer(out_video, fps, W, H)

    # track -> last position + stationary accumulated seconds
    last_pos = {}         # tid -> (cx,cy)
    last_t   = {}         # tid -> t_video
    stationary_s = {}     # tid -> seconds stationary
    alerted = set()

    events: List[Dict[str, Any]] = []
    frame_idx = 0

    while True:
        ok, frame = cap.read()
        if not ok:
            break
        frame_idx += 1
        ts_video = frame_idx / fps

        draw_zone(frame, zone_px, "Pallet Dwell Zone")

        dets = iter_tracks(model, frame, conf=conf, iou=iou, imgsz=imgsz, device=device)
        pallets = []

        for x1,y1,x2,y2,score,cls_id,tid in dets:
            label = (names.get(cls_id, str(cls_id)) or "").lower()
            if label not in pallet_labels:
                continue
            cx, cy = center_of_box(x1,y1,x2,y2)
            if not point_in_zone(cx, cy, zone_px):
                continue
            pallets.append((x1,y1,x2,y2,score,tid, (cx,cy)))

        # update stationary time
        # update dwell state + emit events (rule engine)
        dwell_by_id, new_events = update_dwell_and_events(
            pallets=pallets,
            ts_video=ts_video,
            last_pos=last_pos,
            last_t=last_t,
            stationary_s=stationary_s,
            alerted=alerted,
            stationary_eps_px=stationary_eps_px,
            dwell_seconds=dwell_seconds,
            poc_time_multiplier=poc_time_multiplier,
        )
        events.extend(new_events)

        # draw
        for x1, y1, x2, y2, score, tid, (cx, cy) in pallets:
            dwell = dwell_by_id.get(tid, 0.0)
            color = (255, 165, 0)
            txt = f"pallet#{tid} {score:.2f} dwell:{dwell:.0f}s"
            if dwell >= dwell_seconds:
                color = (0, 0, 255)
                txt += "  ALERT"

            cv2.rectangle(frame, (x1, y1), (x2, y2), color, 2)
            cv2.putText(frame, txt, (x1, max(25, y1 - 8)), cv2.FONT_HERSHEY_SIMPLEX, 0.6, color, 2)

        writer.write(frame)

    cap.release()
    writer.release()

    save_json(f"{out_dir}/events.json", {
        "video": video_path,
        "feature": "pallet",
        "zone_norm": zone_norm,
        "params": {
            "dwell_seconds": dwell_seconds,
            "stationary_eps_px": stationary_eps_px,
            "poc_time_multiplier": poc_time_multiplier
        },
        "events": events
    })

    return out_video, f"{out_dir}/events.json"
