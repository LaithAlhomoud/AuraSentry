import time
from typing import Dict, Any, List, Optional
import cv2

from ultralytics import YOLO
from .common import (
    ensure_dirs, save_json, denorm_zone, draw_zone,
    center_of_box, dist_px, make_writer, iter_tracks, point_in_zone
)
from poc.backend.rules.forklift_rules import (
    update_forklift_speeds,
    proximity_events,
    overspeed_events,
    associate_forklift_drivers,
    build_ground_calibration,
    forklift_ground_points_m,
)
def run_forklift_pipeline(
    video_path: str,
    out_dir: str,
    weights_path: str,   # PLACEHOLDER
    zone_norm: dict,     # {x1,y1,x2,y2} normalized
    conf: float = 0.3,
    iou: float = 0.5,
    imgsz: int = 640,
    device: str = "cpu",
    max_speed_px_s: float = 250.0,
    max_speed_m_s: Optional[float] = None,
    speed_meters_per_px: float = 0.0,
    speed_smoothing_alpha: float = 0.35,
    ground_plane: Optional[dict] = None,
    min_dist_px_forklift_person: float = 140.0,
    min_dist_px_forklift_forklift: float = 160.0,
):
    ensure_dirs(out_dir)

    # ---- LOAD MODEL ----
    model = YOLO(weights_path)  # <-- you will set the correct path
    names = {int(k): v for k, v in (getattr(model, "names", {}) or {}).items()}
    # Expect model has labels: "forklift" and "person"
    forklift_labels = set(["forklift"])
    person_labels = set(["person"])

    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        raise RuntimeError(f"Could not open video: {video_path}")

    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    W = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    H = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))

    zone_px = denorm_zone(zone_norm, W, H)
    out_video = f"{out_dir}/annotated.mp4"
    writer = make_writer(out_video, fps, W, H)

    # Track state for speed
    last_pos = {}   # tid -> (cx, cy)
    last_t   = {}   # tid -> time_s
    speed_px_s = {} # tid -> speed
    speed_m_s = {}  # tid -> speed in m/s (optional calibrated)
    last_pos_m = {}
    last_t_m = {}
    driver_assoc = {}  # tid -> associated driver track
    ground_calib = build_ground_calibration(ground_plane)

    events: List[Dict[str, Any]] = []
    frame_idx = 0
    t0 = time.time()

    while True:
        ok, frame = cap.read()
        if not ok:
            break
        frame_idx += 1
        ts_video = frame_idx / fps  # seconds into video

        draw_zone(frame, zone_px, "Forklift Safety Zone")

        dets = iter_tracks(model, frame, conf=conf, iou=iou, imgsz=imgsz, device=device)

        forklifts = []
        persons = []

        # split
        for x1,y1,x2,y2,score,cls_id,tid in dets:
            label = (names.get(cls_id, str(cls_id)) or "").lower()
            cx, cy = center_of_box(x1,y1,x2,y2)

            # only consider items in the zone for safety rules
            if not point_in_zone(cx, cy, zone_px):
                continue

            if label in forklift_labels:
                forklifts.append((x1,y1,x2,y2,score,tid))
            elif label in person_labels:
                persons.append((x1,y1,x2,y2,score,tid))

        # speed per forklift
        update_forklift_speeds(
            forklifts=forklifts,
            ts_video=ts_video,
            last_pos=last_pos,
            last_t=last_t,
            speed_px_s=speed_px_s,
            speed_m_s=speed_m_s,
            ground_points_m=forklift_ground_points_m(forklifts, ground_calib),
            last_pos_m=last_pos_m,
            last_t_m=last_t_m,
            meters_per_px=float(speed_meters_per_px or 0.0),
            smoothing_alpha=float(speed_smoothing_alpha),
        )
        _, excluded_driver_ids = associate_forklift_drivers(
            ts_video=ts_video,
            forklifts=forklifts,
            persons=persons,
            assoc_state=driver_assoc,
        )
        # proximity checks (events + lines)
        prox_events, prox_lines = proximity_events(
            ts_video=ts_video,
            forklifts=forklifts,
            persons=persons,
            min_dist_fp=min_dist_px_forklift_person,
            min_dist_ff=min_dist_px_forklift_forklift,
            excluded_person_ids=excluded_driver_ids,
        )

        events.extend(prox_events)
        for a, b in prox_lines:
            cv2.line(frame, a, b, (0, 0, 255), 2)

        events.extend(overspeed_events(
            ts_video=ts_video,
            forklifts=forklifts,
            speed_px_s=speed_px_s,
            max_speed_px_s=max_speed_px_s,
            speed_m_s=speed_m_s,
            max_speed_m_s=max_speed_m_s,
        ))

        # draw boxes + speed alerts
        for x1,y1,x2,y2,score,tid in forklifts:
            sp = speed_px_s.get(tid, 0.0)
            sp_m = speed_m_s.get(tid, 0.0)
            color = (0,165,255)
            if speed_meters_per_px and max_speed_m_s is not None:
                label = f"forklift#{tid} {score:.2f} sp:{sp_m:.2f}m/s"
                if sp_m > float(max_speed_m_s):
                    color = (0,0,255)
            else:
                label = f"forklift#{tid} {score:.2f} sp:{sp:.0f}px/s"
                if sp > max_speed_px_s:
                    color = (0,0,255)
            cv2.rectangle(frame, (x1,y1), (x2,y2), color, 2)
            cv2.putText(frame, label, (x1, max(25, y1-8)), cv2.FONT_HERSHEY_SIMPLEX, 0.6, color, 2)

        for x1,y1,x2,y2,score,tid in persons:
            is_driver = tid in excluded_driver_ids
            col = (255, 200, 0) if is_driver else (0, 255, 0)
            who = "driver" if is_driver else "person"
            cv2.rectangle(frame, (x1,y1), (x2,y2), col, 2)
            cv2.putText(frame, f"{who}#{tid} {score:.2f}", (x1, max(25, y1-8)),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.6, col, 2)

        writer.write(frame)

    cap.release()
    writer.release()

    # compress/clean events: remove spam duplicates (simple)
    # For PoC: keep as-is; frontend can group by time bucket
    save_json(f"{out_dir}/events.json", {
        "video": video_path,
        "feature": "forklift",
        "zone_norm": zone_norm,
        "params": {
            "max_speed_px_s": max_speed_px_s,
            "max_speed_m_s": max_speed_m_s,
            "speed_meters_per_px": speed_meters_per_px,
            "speed_smoothing_alpha": speed_smoothing_alpha,
            "ground_plane": ground_plane,
            "min_dist_px_forklift_person": min_dist_px_forklift_person,
            "min_dist_px_forklift_forklift": min_dist_px_forklift_forklift
        },
        "events": events
    })

    return out_video, f"{out_dir}/events.json"
