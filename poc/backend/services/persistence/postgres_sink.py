# services/persistence/postgres_sink.py
import json
import threading
import time
from dataclasses import dataclass
from queue import Queue, Empty
from typing import Dict, Any, Optional

import psycopg
from psycopg.rows import dict_row


@dataclass
class _WriteItem:
    kind: str  # "event" | "stats"
    cam_id: int
    payload: Dict[str, Any]


class PostgresEventSink:
    """
    Non-blocking Postgres writer:
      - camera threads enqueue events
      - a single background worker flushes in batches

    Expects DB schema with table:
      events(warehouse_id, camera_id, zone_id, event_type, severity, event_ts, payload)
    """

    def __init__(
        self,
        dsn: str,
        warehouse_id: str,
        cam_uuid_map: Dict[int, str],
        zone_uuid_map: Optional[Dict[str, str]] = None,
        batch_size: int = 200,
        flush_interval_s: float = 0.5,
        max_queue: int = 50000,
    ):
        self.dsn = dsn
        self.warehouse_id = warehouse_id
        self.cam_uuid_map = cam_uuid_map
        self.zone_uuid_map = zone_uuid_map or {}

        self.batch_size = batch_size
        self.flush_interval_s = flush_interval_s

        self._q: Queue[_WriteItem] = Queue(maxsize=max_queue)
        self._stop = threading.Event()
        self._worker = threading.Thread(target=self._run, daemon=True)
        self._worker.start()

    def close(self):
        self._stop.set()
        self.flush()

    def flush(self) -> None:
        """
        Best-effort: wake worker by waiting briefly.
        (Production: could implement a stronger flush barrier.)
        """
        time.sleep(self.flush_interval_s * 1.2)

    def write_event(self, cam_id: int, event: Dict[str, Any]) -> None:
        try:
            self._q.put_nowait(_WriteItem(kind="event", cam_id=cam_id, payload=event))
        except Exception:
            # Queue full: drop rather than blocking camera threads
            return

    def write_stats(self, cam_id: int, stats: Dict[str, Any]) -> None:
        # Optional later: persist periodic stats snapshots
        return

    def _connect(self):
        # autocommit helps keep the writer simple
        conn = psycopg.connect(self.dsn, autocommit=True, row_factory=dict_row)
        return conn

    def _run(self):
        conn = None
        cur = None

        buf_events = []
        last_flush = time.time()

        while not self._stop.is_set():
            # Ensure connection
            if conn is None:
                try:
                    conn = self._connect()
                    cur = conn.cursor()
                except Exception:
                    conn = None
                    cur = None
                    time.sleep(1.0)
                    continue

            # Collect up to batch_size items
            try:
                item = self._q.get(timeout=0.2)
                if item.kind == "event":
                    buf_events.append(item)
            except Empty:
                pass
            except Exception:
                pass

            now = time.time()
            should_flush = (
                len(buf_events) >= self.batch_size
                or (buf_events and (now - last_flush) >= self.flush_interval_s)
            )

            if not should_flush:
                continue

            # Flush events batch
            try:
                rows = []
                for it in buf_events:
                    cam_uuid = self.cam_uuid_map.get(it.cam_id)
                    if not cam_uuid:
                        continue

                    e = it.payload

                    # optional zone mapping (future)
                    zone_id = None
                    # if your event includes zone_key or zone_name, you can map it here:
                    # zone_id = self.zone_uuid_map.get(e.get("zone_key") or e.get("zone_name"))

                    rows.append((
                        self.warehouse_id,
                        cam_uuid,
                        zone_id,
                        str(e.get("type") or "unknown"),
                        str(e.get("severity") or "low"),
                        float(e.get("ts") or time.time()),
                        json.dumps(e, ensure_ascii=False),
                    ))

                if rows:
                    # event_ts: store as timestamptz from unix seconds
                    cur.executemany(
                        """
                        INSERT INTO events
                          (warehouse_id, camera_id, zone_id, event_type, severity, event_ts, payload)
                        VALUES
                          (%s, %s, %s, %s, %s, to_timestamp(%s), %s::jsonb)
                        """,
                        rows,
                    )

            except Exception:
                # Reset connection on any failure
                try:
                    if cur:
                        cur.close()
                except Exception:
                    pass
                try:
                    if conn:
                        conn.close()
                except Exception:
                    pass
                conn = None
                cur = None
                time.sleep(1.0)

            buf_events.clear()
            last_flush = time.time()