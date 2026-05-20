# services/tracking/ultralytics_bytetrack.py
from typing import List, Tuple
from ultralytics import YOLO

DetT = Tuple[int, int, int, int, float, int, int]  # x1,y1,x2,y2,conf,cls_id,track_id


class UltralyticsByteTrack:
    """
    Thin adapter around Ultralytics `model.track(...)`.
    Stage C will replace this with a real tracker engine without touching pipelines/rules.
    """

    def __init__(self, tracker_cfg: str = "bytetrack.yaml", persist: bool = True):
        self.tracker_cfg = tracker_cfg
        self.persist = persist

    def track(
        self,
        model: YOLO,
        frame_bgr,
        conf: float = 0.3,
        iou: float = 0.5,
        imgsz: int = 640,
        device: str = "cpu",
    ) -> List[DetT]:
        r = model.track(
            frame_bgr,
            persist=self.persist,
            conf=conf,
            iou=iou,
            imgsz=imgsz,
            device=device,
            verbose=False,
            tracker=self.tracker_cfg,
        )[0]

        dets: List[DetT] = []
        if r.boxes is None:
            return dets

        xyxy = r.boxes.xyxy.cpu().numpy()
        confs = r.boxes.conf.cpu().numpy()
        clss = r.boxes.cls.cpu().numpy().astype(int)

        tids = None
        if hasattr(r.boxes, "id") and r.boxes.id is not None:
            tids = r.boxes.id.cpu().numpy().astype(int)

        for i in range(len(xyxy)):
            x1, y1, x2, y2 = map(int, xyxy[i])
            tid = int(tids[i]) if tids is not None else -1
            dets.append((x1, y1, x2, y2, float(confs[i]), int(clss[i]), tid))

        return dets