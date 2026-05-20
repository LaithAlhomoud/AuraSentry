# services/persistence/base.py
from typing import Protocol, Dict, Any, Optional


class EventSink(Protocol):
    """
    Persistence interface for Stage B.
    Implementations: in-memory no-op, postgres, kafka, etc.
    """

    def write_event(self, cam_id: int, event: Dict[str, Any]) -> None:
        ...

    def write_stats(self, cam_id: int, stats: Dict[str, Any]) -> None:
        ...

    def flush(self) -> None:
        ...