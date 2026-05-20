# poc/backend/services/persistence/django_sink.py
import os
import threading
import queue
from typing import Dict, Any, Optional

# Django imports happen inside the worker after django.setup()


class DjangoEventSink:
    """
    Non-blocking EventSink that writes to Django ORM in a background thread.
    Safe for the camera loop: write_event() just enqueues.

    Assumptions:
      - Django project exists in same venv
      - DJANGO_SETTINGS_MODULE is set OR defaults to "control_plane.settings"
      - App name is "warehouse" with models: Warehouse, Camera, Event
    """

    def __init__(
        self,
        warehouse_id: Optional[str] = None,
        cam_uuid_map: Optional[Dict[int, str]] = None,  # external_cam_id -> camera UUID (optional)
        max_queue: int = 10000,
        settings_module: str = "control_plane.control_plane.settings",
    ):
        self.warehouse_id = warehouse_id
        self.cam_uuid_map = cam_uuid_map or {}
        self.settings_module = settings_module

        self._q: "queue.Queue[Dict[str, Any]]" = queue.Queue(maxsize=max_queue)
        self._t: Optional[threading.Thread] = None
        self._stop = threading.Event()

    def start(self) -> None:
        if self._t and self._t.is_alive():
            return
        self._stop.clear()
        self._t = threading.Thread(target=self._worker, daemon=True)
        self._t.start()

    def stop(self, timeout_s: float = 2.0) -> None:
        self._stop.set()
        if self._t:
            self._t.join(timeout=timeout_s)

    # --- EventSink API ---
    def write_event(self, cam_id: int, event: Dict[str, Any]) -> None:
        # Never block camera loop
        try:
            self._q.put_nowait({"kind": "event", "cam_id": cam_id, "event": event})
        except queue.Full:
            # Drop if overloaded (better than stalling inference)
            return

    def write_stats(self, cam_id: int, stats: Dict[str, Any]) -> None:
        # For now we don't persist stats to DB (no model yet). Keep hook for later.
        return

    def flush(self) -> None:
        # Best-effort: wait briefly for queue to drain
        return

    # --- Internal ---
    def _worker(self) -> None:
        import sys
        from pathlib import Path

        here = Path(__file__).resolve()
        repo_root = None
        control_plane_root = None

        # walk upwards until we find: <repo>/control_plane/manage.py
        p = here
        while p != p.parent:
            cand = p / "control_plane" / "manage.py"
            if cand.exists():
                repo_root = p
                control_plane_root = p / "control_plane"  # this folder contains: manage.py, warehouse/, control_plane/
                break
            p = p.parent

        if control_plane_root is None:
            # can't proceed; avoid crashing the worker
            return

        # Add control_plane root to sys.path so `import warehouse` and `import control_plane.settings` work
        sys.path.insert(0, str(control_plane_root))

        import os
        os.environ.setdefault("DJANGO_SETTINGS_MODULE", self.settings_module or "control_plane.settings")

        import django
        django.setup()

        from django.utils import timezone
        from datetime import datetime, timezone as dt_timezone
        from warehouse.models import Warehouse, Camera, Event
        from warehouse.notifications import notify_supervisors_for_event

        # Resolve warehouse once
        wh = None
        try:
            if self.warehouse_id:
                wh = Warehouse.objects.get(id=self.warehouse_id)
            else:
                wh = Warehouse.objects.order_by("created_at").first()
        except Exception:
            wh = None

        while not self._stop.is_set():
            try:
                msg = self._q.get(timeout=0.25)
            except queue.Empty:
                continue

            if msg.get("kind") != "event":
                continue

            cam_id = int(msg["cam_id"])
            evt = msg["event"]

            try:
                # Resolve camera
                cam = None
                cam_uuid = self.cam_uuid_map.get(cam_id)
                if cam_uuid:
                    cam = Camera.objects.get(id=cam_uuid)
                    if wh is None:
                        wh = cam.warehouse
                else:
                    # fallback: match by external_cam_id within warehouse
                    if wh is None:
                        wh = Warehouse.objects.order_by("created_at").first()
                    if wh is not None:
                        cam = Camera.objects.filter(warehouse=wh, external_cam_id=cam_id).first()

                if cam is None or wh is None:
                    continue  # can't write without FK targets

                # event_ts: prefer float unix ts from FastAPI, else now()
                ts = evt.get("ts", None)
                if isinstance(ts, (int, float)):
                    event_ts = datetime.fromtimestamp(float(ts), tz=dt_timezone.utc)
                else:
                    event_ts = timezone.now()

                db_event = Event.objects.create(
                    warehouse=wh,
                    camera=cam,
                    event_type=str(evt.get("type", ""))[:120],
                    severity=str(evt.get("severity", "low"))[:20],
                    event_ts=event_ts,
                    payload=evt,
                )

                try:
                    notify_supervisors_for_event(db_event)
                except Exception:
                    pass
            except Exception:
                # never crash the writer thread permanently
                pass
            finally:
                try:
                    self._q.task_done()
                except Exception:
                    pass
