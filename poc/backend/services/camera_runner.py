import threading
import time
from typing import Optional, Dict, Any, List, Tuple

import cv2
from ultralytics import YOLO

from poc.backend.services.event_store import EventStore
from poc.backend.services.tracking.ultralytics_bytetrack import UltralyticsByteTrack

from poc.backend.rules.forklift_rules import proximity_events as fk_proximity_events
from poc.backend.rules.forklift_rules import overspeed_events as fk_overspeed_events
from poc.backend.rules.forklift_rules import update_forklift_speeds as fk_update_speeds
from poc.backend.rules.forklift_rules import associate_forklift_drivers as fk_associate_drivers
from poc.backend.rules.forklift_rules import build_ground_calibration as fk_build_ground_calib
from poc.backend.rules.forklift_rules import forklift_ground_points_m as fk_ground_points_m
from poc.backend.rules.pallet_rules import update_dwell_and_events as pallet_update_dwell
from poc.backend.rules.ppe_rules import ppe_events_for_people as ppe_events_for_people
from poc.backend.rules.walkway_rules import evaluate_walkway_frame
from poc.backend.rules.zone_utils import (
    _rect_from_shape,
    filter_authorized_walkway_zones,
    shape_to_polygon_px,
)
from poc.backend.pipelines.common import denorm_zone
from poc.backend.config.runtime import RuntimeConfig
import os
from pathlib import Path
from datetime import datetime
from uuid import uuid4


def _center_xy(x1, y1, x2, y2):
    return ((x1 + x2) * 0.5, (y1 + y2) * 0.5)


def draw_box(frame, xyxy, color, thickness=2):
    x1, y1, x2, y2 = map(int, xyxy)
    cv2.rectangle(frame, (x1, y1), (x2, y2), color, thickness)


def draw_label(frame, text, x, y, color, scale=0.6, thickness=2):
    x, y = int(x), int(y)
    cv2.putText(frame, text, (x, y), cv2.FONT_HERSHEY_SIMPLEX, scale, color, thickness, cv2.LINE_AA)


class CameraRunner(threading.Thread):
    """
    Production direction:
      - Owns capture loop + resize + jpeg encode
      - Uses a tracking adapter (Stage C swap point)
      - Calls rule engines (rules/*)
      - Emits events through EventStore
    """

    def __init__(
        self,
        cam_id: int,
        path: str,
        feature: str,
        cam_meta: Dict[str, Any],
        model: Optional[YOLO],
        event_store: EventStore,
        config: RuntimeConfig,
        fps_out: int = 20,
        infer_every_n: int = 1,
        conf: float = 0.6,
        target_w: int = 960,
        jpeg_q: int = 80,
    ):
        super().__init__(daemon=True)
        self.cam_id = cam_id
        self.path = path
        self.feature = feature
        self.cam_meta = cam_meta or {}
        self.model = model
        self.event_store = event_store

        self.config: RuntimeConfig = config

        self.fps_out = fps_out
        self.infer_every_n = infer_every_n
        self.conf = conf
        self.target_w = target_w
        self.jpeg_q = jpeg_q

        self._lock = threading.Lock()
        self._latest_jpg: Optional[bytes] = None
        self._running = True
        self._overlay_enabled = True

        # tracking adapter (Stage C swap)
        self._tracker = UltralyticsByteTrack(tracker_cfg="bytetrack.yaml", persist=True)

        # per-camera memory/state (Stage C will formalize)
        self._fk_prev = {}            # forklift pseudo tracking state for speed (tid->pos/time)
        self._fk_last_pos = {}        # tid -> (cx,cy) for speed calc (rule module expects these)
        self._fk_last_t = {}          # tid -> ts (video seconds-like)
        self._fk_speed = {}           # tid -> speed
        self._fk_speed_m = {}         # tid -> m/s (optional calibrated)
        self._fk_last_pos_m = {}      # tid -> (mx,my) for homography speed
        self._fk_last_t_m = {}        # tid -> ts for homography speed
        self._fk_driver_assoc = {}    # ftid -> {"person_id": int, "last_seen": float, ...}
        self._fk_ground_calib = None
        self._fk_ground_calib_sig = None

        self._pallet_last_pos = {}
        self._pallet_last_t = {}
        self._pallet_stationary_s = {}
        self._pallet_alerted = set()

        self._ppe_last_alert_t = {}   # person_id -> last alert time (seconds)
        self._evidence_root = Path("evidence")
        self._evidence_root.mkdir(parents=True, exist_ok=True)

    def get_latest_jpg(self) -> Optional[bytes]:
        with self._lock:
            return self._latest_jpg

    def set_overlay_enabled(self, enabled: bool):
        self._overlay_enabled = bool(enabled)

    def overlay_enabled(self) -> bool:
        return bool(getattr(self, "_overlay_enabled", True))

    def stop(self):
        self._running = False

    def _emit(
            self,
            typ: str,
            key: str,
            severity: str,
            payload: Dict[str, Any],
            now_ts: float,
            frame_for_evidence=None,
    ):
        """
        Unified event emission helper.
        """
        if self.event_store.should_emit(self.cam_id, typ, key, now_ts):
            evt = {
                "ts": now_ts,
                "time": time.strftime("%Y-%m-%d %H:%M:%S"),
                "cam_id": self.cam_id,
                "cam": self.cam_meta.get("name", f"Cam {self.cam_id:02d}"),
                "area": self.cam_meta.get("area", ""),
                "type": typ,
                "severity": severity,
                **payload,
            }

            if frame_for_evidence is not None:
                snapshot_path = self._save_evidence_image(frame_for_evidence, typ, now_ts)
                if snapshot_path:
                    evt["snapshot_path"] = snapshot_path

            self.event_store.push_event(self.cam_id, evt)

    def _save_evidence_image(self, frame, typ: str, now_ts: float) -> Optional[str]:
        """
        Save annotated frame as JPG and return file path string.
        """
        try:
            dt = datetime.utcfromtimestamp(float(now_ts))
            day_str = dt.strftime("%Y-%m-%d")
            ts_str = dt.strftime("%Y%m%d_%H%M%S")

            cam_folder = f"cam_{self.cam_id:02d}"
            typ_folder = str(typ or "event").strip().lower()

            out_dir = self._evidence_root / day_str / cam_folder / typ_folder
            out_dir.mkdir(parents=True, exist_ok=True)

            filename = f"{ts_str}_{uuid4().hex[:8]}.jpg"
            out_path = out_dir / filename

            ok = cv2.imwrite(str(out_path), frame, [int(cv2.IMWRITE_JPEG_QUALITY), 85])
            if not ok:
                return None

            return str(out_path)
        except Exception:
            return None

    def _draw_walkway_zone_outlines(self, frame, walkway_zones: List[Dict[str, Any]], W: int, H: int) -> None:
        col = (0, 200, 120)
        for z in walkway_zones:
            sh = z.get("shape") or {}
            if sh.get("points"):
                poly = shape_to_polygon_px(sh, W, H)
                if poly is not None:
                    cv2.polylines(frame, [poly], True, col, 2)
                continue
            r = _rect_from_shape(sh)
            if r:
                x1, y1, x2, y2 = denorm_zone({"x1": r[0], "y1": r[1], "x2": r[2], "y2": r[3]}, W, H)
                cv2.rectangle(frame, (x1, y1), (x2, y2), col, 2)

    def _apply_walkway_overlays_and_emit(
        self,
        frame,
        people: List[Tuple[int, int, int, int, float, int]],
        now_ts: float,
        w: int,
        h: int,
    ) -> None:
        ws = filter_authorized_walkway_zones(self.config.zones)
        if not ws or not getattr(self.config.walkway, "enabled", True):
            return
        violations, overlays = evaluate_walkway_frame(people, self.config.zones, w, h)
        if self.overlay_enabled():
            self._draw_walkway_zone_outlines(frame, ws, w, h)
            for o in overlays:
                x1, y1, x2, y2 = o["bbox"]
                fx, fy = o["foot"]
                col = (0, 220, 120) if o["ok"] else (0, 0, 255)
                cv2.rectangle(frame, (x1, y1), (x2, y2), col, 3)
                cv2.circle(frame, (fx, fy), 10, col, 2)
        for v in violations:
            self._emit(
                typ="walkway_violation",
                key=str(v["person_id"]),
                severity="high",
                payload={
                    "person_id": v["person_id"],
                    "foot": [v["foot"][0], v["foot"][1]],
                    "frame_w": int(w),
                    "frame_h": int(h),
                },
                now_ts=now_ts,
                frame_for_evidence=frame.copy(),
            )

    def run(self):
        cap = cv2.VideoCapture(self.path)
        frame_i = 0
        last_emit = 0.0
        alarm_reset_s = 8.0

        while self._running:
            ok, frame = cap.read()
            if not ok or frame is None:
                cap.release()
                cap = cv2.VideoCapture(self.path)
                time.sleep(0.05)
                continue

            frame_i += 1

            # resize
            h, w = frame.shape[:2]
            if w > self.target_w:
                scale = self.target_w / float(w)
                frame = cv2.resize(frame, (self.target_w, int(h * scale)))
                # Keep geometry dimensions in sync with the processed frame.
                h, w = frame.shape[:2]

            # overlays: top labels
            if self.overlay_enabled():
                ts_str = time.strftime("%Y-%m-%d %H:%M:%S")
                label = f"{self.cam_meta.get('name','Cam')} • {self.cam_meta.get('area','')}"
                cv2.putText(frame, label, (16, 28), cv2.FONT_HERSHEY_SIMPLEX, 0.75, (255, 255, 255), 2, cv2.LINE_AA)
                cv2.putText(frame, ts_str, (16, 54), cv2.FONT_HERSHEY_SIMPLEX, 0.65, (180, 220, 255), 2, cv2.LINE_AA)

            # alarm auto-reset
            self.event_store.auto_reset_alarm(self.cam_id, alarm_reset_s)

            # inference/rules every N frames
            if self.model is not None and (frame_i % self.infer_every_n == 0):
                try:
                    now_ts = time.time()
                    names = getattr(self.model, "names", None) or {}

                    # Track detections (x1,y1,x2,y2,conf,cls,tid)
                    dets = self._tracker.track(
                        model=self.model,
                        frame_bgr=frame,
                        conf=self.conf,
                        iou=self.config.iou,
                        imgsz=self.config.imgsz,
                        device=self.config.device,
                    )

                    # Convert to friendly list: (x1,y1,x2,y2,conf,label,tid)
                    boxes = []
                    for (x1, y1, x2, y2, confv, cls_id, tid) in dets:
                        label = str(names.get(int(cls_id), cls_id)).lower().strip()
                        boxes.append((x1, y1, x2, y2, float(confv), label, int(tid)))

                    if self.feature == "forklift":
                        min_fp = self.config.forklift.min_dist_fk_person_px
                        min_ff = self.config.forklift.min_dist_fk_fk_px
                        max_sp = self.config.forklift.max_speed_px_s
                        max_sp_m = getattr(self.config.forklift, "max_speed_m_s", None)
                        m_per_px = float(getattr(self.config.forklift, "speed_meters_per_px", 0.0) or 0.0)
                        speed_alpha = float(getattr(self.config.forklift, "speed_smoothing_alpha", 0.35) or 0.35)
                        drv_iou = float(getattr(self.config.forklift, "driver_assoc_min_iou", 0.12) or 0.12)
                        drv_cdr = float(getattr(self.config.forklift, "driver_assoc_max_center_ratio", 0.50) or 0.50)
                        drv_ttl = float(getattr(self.config.forklift, "driver_assoc_ttl_s", 1.0) or 1.0)

                        forklifts = [(x1, y1, x2, y2, confv, tid) for (x1, y1, x2, y2, confv, lab, tid) in boxes if "forklift" in lab]
                        persons   = [(x1, y1, x2, y2, confv, tid) for (x1, y1, x2, y2, confv, lab, tid) in boxes if "person" in lab]

                        # Build/rebuild optional homography calibration if config changed.
                        gp_cfg = getattr(self.config.forklift, "ground_plane", None)
                        gp_sig = repr(gp_cfg)
                        if gp_sig != self._fk_ground_calib_sig:
                            self._fk_ground_calib = fk_build_ground_calib(gp_cfg)
                            self._fk_ground_calib_sig = gp_sig
                        ground_points = fk_ground_points_m(forklifts, self._fk_ground_calib)

                        # speed update (rule module)
                        fk_update_speeds(
                            forklifts=forklifts,
                            ts_video=now_ts,  # using wall time for live; Stage C will normalize
                            last_pos=self._fk_last_pos,
                            last_t=self._fk_last_t,
                            speed_px_s=self._fk_speed,
                            speed_m_s=self._fk_speed_m,
                            ground_points_m=ground_points,
                            last_pos_m=self._fk_last_pos_m,
                            last_t_m=self._fk_last_t_m,
                            meters_per_px=m_per_px,
                            smoothing_alpha=speed_alpha,
                        )

                        _, excluded_driver_ids = fk_associate_drivers(
                            ts_video=now_ts,
                            forklifts=forklifts,
                            persons=persons,
                            assoc_state=self._fk_driver_assoc,
                            min_iou=drv_iou,
                            max_center_ratio=drv_cdr,
                            ttl_s=drv_ttl,
                        )

                        # overlays: draw boxes
                        if self.overlay_enabled():
                            for (x1, y1, x2, y2, confv, lab, tid) in boxes:
                                if "forklift" in lab:
                                    draw_box(frame, (x1, y1, x2, y2), (0, 165, 255), 2)
                                    draw_label(frame, f"forklift {confv:.2f}", x1, y1 - 6, (0, 165, 255), 0.55, 2)
                                    sp_px = self._fk_speed.get(tid, 0.0)
                                    sp_m = self._fk_speed_m.get(tid, 0.0)
                                    is_over = (sp_m > float(max_sp_m)) if (max_sp_m is not None and m_per_px > 0) else (sp_px > max_sp)
                                    col = (0, 0, 255) if is_over else (255, 255, 255)
                                    cxy = _center_xy(x1, y1, x2, y2)
                                    if m_per_px > 0:
                                        draw_label(frame, f"{sp_m:.2f} m/s", cxy[0] + 6, cxy[1] + 18, col, 0.55, 2)
                                    else:
                                        draw_label(frame, f"{int(sp_px)} px/s", cxy[0] + 6, cxy[1] + 18, col, 0.55, 2)
                                elif "person" in lab:
                                    if tid in excluded_driver_ids:
                                        draw_box(frame, (x1, y1, x2, y2), (255, 200, 0), 2)
                                        draw_label(frame, f"driver {confv:.2f}", x1, y1 - 6, (255, 200, 0), 0.55, 2)
                                    else:
                                        draw_box(frame, (x1, y1, x2, y2), (0, 255, 0), 2)
                                        draw_label(frame, f"person {confv:.2f}", x1, y1 - 6, (0, 255, 0), 0.55, 2)

                        # proximity events (rule module returns events + lines)
                        zones = self.config.zones
                        from poc.backend.rules.zone_utils import pick_zone_rect_norm
                        H, W = frame.shape[:2]
                        zone_rect_norm = pick_zone_rect_norm(zones, prefer_names=("forklift", "safety"))

                        prox_events, prox_lines = fk_proximity_events(
                            ts_video=now_ts,
                            forklifts=forklifts,
                            persons=persons,
                            min_dist_fp=min_fp,
                            min_dist_ff=min_ff,
                            zone_rect_norm=zone_rect_norm,
                            frame_wh=(W, H),
                            excluded_person_ids=excluded_driver_ids,
                        )

                        if self.overlay_enabled():
                            for a, b in prox_lines:
                                cv2.line(frame, a, b, (0, 0, 255), 2)

                        # Emit live event types to match your current API contract
                        # forklift-person
                        close_fp = sum(1 for e in prox_events if e.get("type") == "unsafe_proximity_forklift_person")
                        if close_fp > 0:
                            self._emit(
                                typ="forklift_person_proximity",
                                key="zone",
                                severity="high",
                                payload={"count": int(close_fp)},
                                now_ts=now_ts,
                            )

                        # forklift-forklift
                        close_ff = sum(1 for e in prox_events if e.get("type") == "unsafe_proximity_forklift_forklift")
                        if close_ff > 0:
                            self._emit(
                                typ="forklift_forklift_proximity",
                                key="zone",
                                severity="medium",
                                payload={"count": int(close_ff)},
                                now_ts=now_ts,
                                frame_for_evidence=frame.copy()
                            )

                        # overspeed events
                        os_events = fk_overspeed_events(
                            ts_video=now_ts,
                            forklifts=forklifts,
                            speed_px_s=self._fk_speed,
                            max_speed_px_s=max_sp,
                            speed_m_s=self._fk_speed_m,
                            max_speed_m_s=max_sp_m,
                            zone_rect_norm=zone_rect_norm,
                            frame_wh=(W, H),
                        )

                        if len(os_events) > 0:
                            max_seen_px = max(float(e.get("speed_px_s", 0.0) or 0.0) for e in os_events)
                            max_seen_m = max(float(e.get("speed_m_s", 0.0) or 0.0) for e in os_events)
                            self._emit(
                                typ="forklift_overspeed",
                                key="zone",
                                severity="medium",
                                payload={
                                    "count": int(len(os_events)),
                                    "max_speed_px_s": max_seen_px,
                                    "max_speed_m_s": max_seen_m if m_per_px > 0 else None,
                                },
                                now_ts=now_ts,
                                frame_for_evidence=frame.copy()
                            )

                    elif self.feature == "pallet":
                        dwell_seconds = self.config.pallet.pallet_dwell_s
                        eps_px = self.config.pallet.pallet_stationary_eps_px
                        poc_mult = self.config.pallet.pallet_time_multiplier

                        pallets = []
                        for (x1, y1, x2, y2, confv, lab, tid) in boxes:
                            if "pallet" not in lab:
                                continue
                            cx, cy = _center_xy(x1, y1, x2, y2)
                            pallets.append((int(x1), int(y1), int(x2), int(y2), float(confv), int(tid), (int(cx), int(cy))))

                        dwell_by_id, new_events = pallet_update_dwell(
                            pallets=pallets,
                            ts_video=now_ts,
                            last_pos=self._pallet_last_pos,
                            last_t=self._pallet_last_t,
                            stationary_s=self._pallet_stationary_s,
                            alerted=self._pallet_alerted,
                            stationary_eps_px=eps_px,
                            dwell_seconds=dwell_seconds,
                            poc_time_multiplier=poc_mult,
                            forget_after_s=float(getattr(self.config.pallet, "pallet_forget_s", 6.0)),
                        )

                        # overlays
                        if self.overlay_enabled():
                            for (x1, y1, x2, y2, confv, tid, _cxy) in pallets:
                                dwell = dwell_by_id.get(tid, 0.0)
                                over = dwell >= dwell_seconds
                                col = (0, 0, 255) if over else (0, 165, 255)
                                draw_box(frame, (x1, y1, x2, y2), col, 3 if over else 2)
                                draw_label(frame, f"pallet {confv:.2f} dwell:{int(dwell)}s" + (" ALERT" if over else ""),
                                           x1, y1 - 8, col, 0.6 if not over else 0.7, 2)

                        if len(new_events) > 0:
                            self._emit(
                                typ="pallet_dwell",
                                key="zone",
                                severity="medium",
                                payload={
                                    "count": 1,
                                    "dwell_s": int(new_events[0].get("dwell_seconds", 0)),
                                    "pallet_id": int(new_events[0].get("pallet_id", -1)),
                                },
                                now_ts=now_ts,
                                frame_for_evidence=frame.copy()
                            )

                    elif self.feature == "ppe":
                        required = dict(self.config.ppe.ppe_required)
                        cooldown_s = self.config.ppe.ppe_entry_cooldown_s

                        people = []
                        items = []
                        for (x1, y1, x2, y2, confv, lab, tid) in boxes:
                            if lab == "person":
                                people.append((int(x1), int(y1), int(x2), int(y2), float(confv), int(tid)))
                            else:
                                items.append((int(x1), int(y1), int(x2), int(y2), float(confv), lab, int(tid)))

                        results, new_events = ppe_events_for_people(
                            ts_video=now_ts,
                            people=people,
                            items=items,
                            required=required,
                            last_alert_t=self._ppe_last_alert_t,
                            entry_cooldown_s=cooldown_s,
                        )

                        # overlays
                        if self.overlay_enabled():
                            # draw items lightly
                            for (x1, y1, x2, y2, confv, lab, tid) in boxes:
                                if lab == "person":
                                    continue
                                draw_box(frame, (x1, y1, x2, y2), (200, 200, 200), 1)

                            for res in results:
                                pid = res["person_id"]
                                missing = res["missing"]
                                ok_ppe = res["ok"]

                                # find person bbox again
                                for (px1, py1, px2, py2, ps, ptid) in people:
                                    if ptid != pid:
                                        continue
                                    col = (0, 200, 0) if ok_ppe else (0, 0, 255)
                                    draw_box(frame, (px1, py1, px2, py2), col, 3 if not ok_ppe else 2)
                                    txt = f"person#{pid} PPE OK" if ok_ppe else f"person#{pid} MISSING: {', '.join(missing)}"
                                    draw_label(frame, txt, px1, py1 - 8, col, 0.7, 2)
                                    break

                        if len(new_events) > 0:
                            # merge missing keys across events for a single alert type key
                            missing_all = set()
                            for e in new_events:
                                for m in e.get("missing", []):
                                    missing_all.add(m)
                            missing_sorted = sorted(missing_all)
                            if missing_sorted:
                                self._emit(
                                    typ=f"ppe_missing_{'_'.join(missing_sorted)}",
                                    key="_".join(missing_sorted),
                                    severity="high",
                                    payload={"count": len(missing_sorted), "missing": missing_sorted},
                                    now_ts=now_ts,
                                    frame_for_evidence=frame.copy(),
                                )

                        self._apply_walkway_overlays_and_emit(frame, people, now_ts, w, h)

                    elif self.feature == "walkway":
                        people = []
                        for (x1, y1, x2, y2, confv, lab, tid) in boxes:
                            if lab == "person":
                                people.append((int(x1), int(y1), int(x2), int(y2), float(confv), int(tid)))
                        if self.overlay_enabled():
                            for (x1, y1, x2, y2, confv, lab, tid) in boxes:
                                if lab != "person":
                                    draw_box(frame, (x1, y1, x2, y2), (180, 180, 180), 1)
                        self._apply_walkway_overlays_and_emit(frame, people, now_ts, w, h)

                    else:
                        # generic
                        if len(boxes) > 0:
                            self._emit(
                                typ="generic_detection",
                                key="any",
                                severity="low",
                                payload={"count": int(len(boxes))},
                                now_ts=now_ts,
                            )
                except Exception as e:
                    print(f"[Cam {self.cam_id}] error: {e}")

            # encode jpeg for streaming
            ret, jpg = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), int(self.jpeg_q)])
            if ret:
                with self._lock:
                    self._latest_jpg = jpg.tobytes()

            # cap output FPS
            now = time.time()
            wait = max(0.0, (1.0 / float(self.fps_out)) - (now - last_emit))
            if wait:
                time.sleep(wait)
            last_emit = time.time()