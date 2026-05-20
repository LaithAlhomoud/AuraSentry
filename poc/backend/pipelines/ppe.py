import time
from typing import Dict, Any, List
import cv2

from ultralytics import YOLO
from .common import (
    ensure_dirs, save_json, denorm_zone, draw_zone,
    center_of_box, make_writer, iter_tracks, point_in_zone
)

from poc.backend.rules.ppe_rules import ppe_events_for_people
def region_gate(item_key: str, cx: int, cy: int, person_box):
    x1,y1,x2,y2,_score,_tid = person_box
    h = max(1, y2-y1)
    ry = (cy - y1) / h
    if item_key == "helmet": return ry <= 0.35
    if item_key == "mask":   return 0.10 <= ry <= 0.60
    if item_key == "vest":   return 0.25 <= ry <= 0.80
    if item_key == "gloves": return 0.25 <= ry <= 0.85
    if item_key == "shoes":  return ry >= 0.70
    return True

def run_ppe_pipeline(
    video_path: str,
    out_dir: str,
    weights_path: str,    # PLACEHOLDER
    entry_zone_norm: dict,
    required: Dict[str, bool],   # e.g. {"helmet":True, "vest":True, ...}
    conf: float = 0.35,
    iou: float = 0.5,
    imgsz: int = 640,
    device: str = "cpu",
    entry_cooldown_s: float = 6.0,   # don’t alert repeatedly for same person
):
    ensure_dirs(out_dir)

    model = YOLO(weights_path)
    names = {int(k): v for k, v in (getattr(model, "names", {}) or {}).items()}

    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        raise RuntimeError(f"Could not open video: {video_path}")

    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    W = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    H = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))

    zone_px = denorm_zone(entry_zone_norm, W, H)
    out_video = f"{out_dir}/annotated.mp4"
    writer = make_writer(out_video, fps, W, H)

    # person_id -> last alert time (video seconds)
    last_alert_t = {}

    events: List[Dict[str, Any]] = []
    frame_idx = 0

    while True:
        ok, frame = cap.read()
        if not ok:
            break
        frame_idx += 1
        ts_video = frame_idx / fps

        draw_zone(frame, zone_px, "PPE ENTRY")

        dets = iter_tracks(model, frame, conf=conf, iou=iou, imgsz=imgsz, device=device)

        people = []
        items = []

        for x1,y1,x2,y2,score,cls_id,tid in dets:
            label = (names.get(cls_id, str(cls_id)) or "").lower().strip()
            cx, cy = center_of_box(x1,y1,x2,y2)

            # Only enforce when person is in entry zone
            if label == "person":
                if point_in_zone(cx, cy, zone_px):
                    people.append((x1,y1,x2,y2,score,tid))
            else:
                # Keep item detections even if outside zone; association will filter by person box
                items.append((x1,y1,x2,y2,score,label,tid))

        # Build per-person PPE status + events (rule engine)
        results, new_events = ppe_events_for_people(
            ts_video=ts_video,
            people=people,
            items=items,
            required=required,
            last_alert_t=last_alert_t,
            entry_cooldown_s=entry_cooldown_s,
        )
        events.extend(new_events)

        # draw
        for res in results:
            ptid = res["person_id"]
            missing = res["missing"]
            ok_ppe = res["ok"]

            # find that person's box again for drawing
            # (keeps this patch minimal; later we’ll return boxes directly)
            for (px1, py1, px2, py2, ps, _ptid2) in people:
                if _ptid2 != ptid:
                    continue

                color = (0, 200, 0) if ok_ppe else (0, 0, 255)
                cv2.rectangle(frame, (px1, py1), (px2, py2), color, 2)
                label_txt = f"person#{ptid} PPE OK" if ok_ppe else f"person#{ptid} MISSING: {','.join(missing)}"
                cv2.putText(frame, label_txt, (px1, max(25, py1 - 8)), cv2.FONT_HERSHEY_SIMPLEX, 0.7, color, 2)
                break

        writer.write(frame)

    cap.release()
    writer.release()

    save_json(f"{out_dir}/events.json", {
        "video": video_path,
        "feature": "ppe",
        "zone_norm": entry_zone_norm,
        "required": required,
        "events": events
    })

    return out_video, f"{out_dir}/events.json"
