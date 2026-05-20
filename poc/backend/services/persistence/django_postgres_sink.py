import uuid
from datetime import datetime, timezone
from typing import Dict, Any

from psycopg import connect
from psycopg.types.json import Jsonb


def _utcnow():
    return datetime.now(timezone.utc)


class DjangoPostgresEventSink:
    """
    Writes FastAPI events into Django-managed table: events
    """

    def __init__(self, dsn: str, warehouse_id: str, cam_uuid_map: Dict[int, str]):
        self.dsn = dsn
        self.warehouse_id = str(warehouse_id)
        self.cam_uuid_map = {int(k): str(v) for k, v in cam_uuid_map.items()}

    def write_event(self, cam_id: int, event: Dict[str, Any]) -> None:
        cam_uuid = self.cam_uuid_map.get(int(cam_id))
        if not cam_uuid:
            return

        ev_id = str(uuid.uuid4())

        ts = event.get("ts", None)
        if isinstance(ts, (int, float)):
            event_ts = datetime.fromtimestamp(ts, tz=timezone.utc)
        else:
            event_ts = _utcnow()

        event_type = str(event.get("type", "unknown"))
        severity = str(event.get("severity", "low"))

        payload = dict(event)
        payload.pop("ts", None)
        payload.pop("type", None)
        payload.pop("severity", None)

        sql = """
        INSERT INTO events (id, warehouse_id, camera_id, event_type, severity, event_ts, payload, created_at)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
        """

        with connect(self.dsn) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    sql,
                    (
                        ev_id,
                        self.warehouse_id,
                        cam_uuid,
                        event_type,
                        severity,
                        event_ts,
                        Jsonb(payload),
                        _utcnow(),
                    ),
                )
            conn.commit()

    def write_stats(self, cam_id: int, stats: Dict[str, Any]) -> None:
        # later: store to aggregates table
        return

    def flush(self) -> None:
        return