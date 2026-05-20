# services/event_store.py
import threading
import time
from collections import deque
from typing import Any, Dict, List, Optional
from poc.backend.services.persistence.noop import NoopEventSink
from poc.backend.services.persistence.base import EventSink




class EventStore:
    """
    In-memory event + stats store.
    (Stage B will replace internals with DB, but API stays the same.)
    """

    def __init__(self, cam_ids: List[int], max_events_per_cam: int = 300, sink: Optional[EventSink] = None,):
        self._lock = threading.Lock()
        self.sink = sink or NoopEventSink()

        self.events: Dict[int, deque] = {cid: deque(maxlen=max_events_per_cam) for cid in cam_ids}
        self.stats: Dict[int, Dict[str, Any]] = {
            cid: {
                "alerts_today": 0,
                "events_processed": 0,
                "alarm": False,
                "last_event_ts": 0.0,
                "last_high_ts": 0.0,
            }
            for cid in cam_ids
        }

        # cooldown per (cam_id, type, key)
        self._last_event_ts: Dict[str, float] = {}

        # event cooldowns (same as your PoC defaults)
        self.event_cooldown_s: Dict[str, float] = {
            "forklift_person_proximity": 8.0,
            "forklift_forklift_proximity": 8.0,
            "forklift_overspeed": 6.0,
            "pallet_dwell": 8.0,
            "ppe_missing": 12.0,
            "walkway_violation": 8.0,
            "generic_detection": 10.0,
        }

    def _cooldown_key(self, cam_id: int, typ: str, key: str) -> str:
        return f"{cam_id}:{typ}:{key}"

    def should_emit(self, cam_id: int, typ: str, key: str, now_ts: float) -> bool:
        cd = self.event_cooldown_s.get(typ, 3.0)
        k = self._cooldown_key(cam_id, typ, key)
        with self._lock:
            last = self._last_event_ts.get(k, 0.0)
            if (now_ts - last) >= cd:
                self._last_event_ts[k] = now_ts
                return True
        return False

    def push_event(self, cam_id: int, event: Dict[str, Any]):
        """
        Adds event + updates stats.
        Assumes cooldown already checked.
        """
        # Update in-memory (fast + locked)
        with self._lock:
            self.events[cam_id].appendleft(event)
            self.stats[cam_id]["events_processed"] += 1

            sev = (event.get("severity") or "").lower()
            if sev in ("high", "critical"):
                self.stats[cam_id]["alerts_today"] += 1
                self.stats[cam_id]["alarm"] = True
                self.stats[cam_id]["last_high_ts"] = time.time()

            self.stats[cam_id]["last_event_ts"] = time.time()
            stats_snapshot = dict(self.stats[cam_id])

        # Forward to persistence OUTSIDE the lock (never block camera loop)
        try:
            self.sink.write_event(cam_id, event)
            self.sink.write_stats(cam_id, stats_snapshot)
        except Exception:
            pass

    def auto_reset_alarm(self, cam_id: int, alarm_reset_s: float):
        with self._lock:
            last_hi = self.stats[cam_id].get("last_high_ts", 0.0)
            if self.stats[cam_id]["alarm"] and last_hi and (time.time() - last_hi) > alarm_reset_s:
                self.stats[cam_id]["alarm"] = False

    def get_cam_stats(self, cam_id: int) -> Dict[str, Any]:
        with self._lock:
            return dict(self.stats.get(cam_id, {}))

    def summary(self) -> Dict[str, Any]:
        with self._lock:
            stats_copy = {cid: dict(self.stats[cid]) for cid in self.stats}

        total_alerts = sum(stats_copy[cid]["alerts_today"] for cid in stats_copy)
        total_events = sum(stats_copy[cid]["events_processed"] for cid in stats_copy)
        alarm_cams = [cid for cid in stats_copy if stats_copy[cid].get("alarm")]

        return {
            "alerts_today": int(total_alerts),
            "events_processed": int(total_events),
            "alarm_cams": alarm_cams,
        }

    def recent_events(self, cam_id: Optional[int] = None, limit: int = 20) -> List[Dict[str, Any]]:
        with self._lock:
            if cam_id is not None:
                return list(self.events.get(cam_id, []))[:limit]

            merged: List[Dict[str, Any]] = []
            for cid in self.events:
                merged.extend(list(self.events[cid])[:limit])
            merged.sort(key=lambda e: e.get("ts", 0), reverse=True)
            return merged[:limit]