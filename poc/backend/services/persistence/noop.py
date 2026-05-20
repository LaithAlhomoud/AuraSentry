# services/persistence/noop.py
from typing import Dict, Any
from .base import EventSink


class NoopEventSink:
    def write_event(self, cam_id: int, event: Dict[str, Any]) -> None:
        return

    def write_stats(self, cam_id: int, stats: Dict[str, Any]) -> None:
        return

    def flush(self) -> None:
        return