from typing import Dict, Any, Optional

from poc.backend.services.camera_runner import CameraRunner
from poc.backend.services.event_store import EventStore
from poc.backend.config.runtime import RuntimeConfig


class CameraRegistry:
    def __init__(
        self,
        event_store: EventStore,
        model_factory,
        runner_kwargs: Optional[Dict[str, Any]] = None,
    ):
        self.event_store = event_store
        self.model_factory = model_factory
        self.runner_kwargs = runner_kwargs or {}

        self.runners: Dict[int, CameraRunner] = {}
        self.snapshot: Dict[int, Dict[str, Any]] = {}

    def sync_from_snapshot(self, snapshot: Dict[int, Dict[str, Any]]) -> Dict[str, Any]:
        """
        snapshot:
          { cam_id: {"path": str, "meta": dict, "config": RuntimeConfig}, ... }

        Behavior:
          - stop removed cameras
          - restart changed cameras (path/feature)
          - keep running cameras otherwise
        """
        report = {"started": [], "stopped": [], "restarted": [], "kept": []}

        # stop removed
        existing = set(self.runners.keys())
        desired = set(snapshot.keys())
        removed = existing - desired
        for cam_id in removed:
            self.stop_one(cam_id)
            report["stopped"].append(cam_id)

        # start/restart/keep
        for cam_id, item in snapshot.items():
            path = item["path"]
            meta = item["meta"]
            cfg: RuntimeConfig = item["config"]
            feature = (meta or {}).get("feature", "generic")

            r = self.runners.get(cam_id)

            # decide if restart is needed
            needs_restart = False
            if r and r.is_alive():
                if getattr(r, "path", None) != path:
                    needs_restart = True
                if getattr(r, "feature", None) != feature:
                    needs_restart = True
            else:
                r = None

            if r is None:
                self.start_one(cam_id, path, feature, meta, cfg)
                report["started"].append(cam_id)
            elif needs_restart:
                self.restart_one(cam_id, path, feature, meta, cfg)
                report["restarted"].append(cam_id)
            else:
                # update config live (no restart)
                try:
                    r.config = cfg
                    r.cam_meta = meta or {}
                except Exception:
                    pass
                report["kept"].append(cam_id)

        self.snapshot = snapshot
        return report

    def start_one(self, cam_id: int, path: str, feature: str, cam_meta: Dict[str, Any], cfg: RuntimeConfig) -> bool:
        if cam_id in self.runners and self.runners[cam_id].is_alive():
            return True

        if not path:
            return False

        model = self.model_factory(feature)

        r = CameraRunner(
            cam_id=cam_id,
            path=path,
            feature=feature,
            cam_meta=cam_meta or {},
            model=model,
            event_store=self.event_store,
            config=cfg,
            **self.runner_kwargs,
        )
        self.runners[cam_id] = r
        r.start()
        return True

    def stop_one(self, cam_id: int) -> bool:
        r = self.runners.get(cam_id)
        if not r:
            return False
        r.stop()
        return True

    def restart_one(self, cam_id: int, path: str, feature: str, cam_meta: Dict[str, Any], cfg: RuntimeConfig) -> bool:
        self.stop_one(cam_id)
        return self.start_one(cam_id, path, feature, cam_meta, cfg)

    def get_runner(self, cam_id: int) -> Optional[CameraRunner]:
        return self.runners.get(cam_id)

    def health(self, cam_id: int) -> Dict[str, Any]:
        r = self.runners.get(cam_id)
        return {
            "cam_id": cam_id,
            "running": bool(r and r.is_alive()),
            "has_frame": bool(r and r.get_latest_jpg()),
            "feature": getattr(r, "feature", None),
        }

    def stop_all(self) -> None:
        for cid in list(self.runners.keys()):
            self.stop_one(cid)
