from poc.backend.services.tracking.ultralytics_bytetrack import UltralyticsByteTrack
import os, json, math, time
from dataclasses import dataclass
from typing import List, Dict, Tuple, Optional

import cv2
import numpy as np
from ultralytics import YOLO


# -----------------------------
# Paths
# -----------------------------
def ensure_dirs(*paths: str):
    for p in paths:
        os.makedirs(p, exist_ok=True)

def save_json(path: str, data: dict):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)

# -----------------------------
# Simple zone utils (rect zone)
# zone = {x1,y1,x2,y2} in normalized 0..1
# -----------------------------
def denorm_zone(zone_norm: dict, W: int, H: int) -> Tuple[int,int,int,int]:
    x1 = int(zone_norm["x1"] * W)
    y1 = int(zone_norm["y1"] * H)
    x2 = int(zone_norm["x2"] * W)
    y2 = int(zone_norm["y2"] * H)
    x1, x2 = sorted([x1, x2])
    y1, y2 = sorted([y1, y2])
    return x1, y1, x2, y2

def point_in_zone(cx: int, cy: int, zone_px: Tuple[int,int,int,int]) -> bool:
    x1,y1,x2,y2 = zone_px
    return x1 <= cx <= x2 and y1 <= cy <= y2

def draw_zone(frame, zone_px, label="ZONE"):
    x1,y1,x2,y2 = zone_px
    cv2.rectangle(frame, (x1,y1), (x2,y2), (0,165,255), 2)
    cv2.putText(frame, label, (x1, max(25, y1-8)), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0,165,255), 2)

def center_of_box(x1,y1,x2,y2):
    return (int((x1+x2)/2), int((y1+y2)/2))

def dist_px(a, b):
    return math.hypot(a[0]-b[0], a[1]-b[1])

# -----------------------------
# Video writer helper
# -----------------------------
def make_writer(out_path: str, fps: float, W: int, H: int):
    fourcc = cv2.VideoWriter_fourcc(*"mp4v")
    return cv2.VideoWriter(out_path, fourcc, fps, (W, H))

# -----------------------------
# Tracker wrapper
# Uses Ultralytics built-in tracking (ByteTrack)
# -----------------------------
# Single shared adapter instance (keeps persist behavior consistent)
_TRACKER = UltralyticsByteTrack(tracker_cfg="bytetrack.yaml", persist=True)
def iter_tracks(model: YOLO, frame_bgr, conf=0.3, iou=0.5, imgsz=640, device="cpu"):
    """
    Returns list of detections with track IDs:
    Each det: (x1,y1,x2,y2, conf, cls_id, track_id)
    """
    return _TRACKER.track(
        model=model,
        frame_bgr=frame_bgr,
        conf=conf,
        iou=iou,
        imgsz=imgsz,
        device=device,
    )