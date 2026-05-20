# db/bootstrap.py
from typing import Dict, Any, Tuple

import psycopg
from psycopg.rows import dict_row


def bootstrap_warehouse_and_cameras(
    dsn: str,
    cam_sources: Dict[int, str],
    cam_meta: Dict[int, Dict[str, Any]],
    default_warehouse_name: str = "Warehouse 01",
) -> Tuple[str, Dict[int, str]]:
    """
    Returns:
      warehouse_id (uuid as str),
      cam_uuid_map: external_cam_id(int) -> camera_uuid(str)
    """

    with psycopg.connect(dsn, row_factory=dict_row) as conn:
        with conn.cursor() as cur:
            # 1) warehouse
            cur.execute(
                "SELECT id FROM warehouses ORDER BY created_at ASC LIMIT 1"
            )
            row = cur.fetchone()
            if row:
                wh_id = str(row["id"])
            else:
                cur.execute(
                    "INSERT INTO warehouses (name) VALUES (%s) RETURNING id",
                    (default_warehouse_name,),
                )
                wh_id = str(cur.fetchone()["id"])
                conn.commit()

            # 2) cameras (upsert by warehouse_id + external_cam_id)
            cam_uuid_map: Dict[int, str] = {}

            for ext_id, path in cam_sources.items():
                meta = cam_meta.get(ext_id, {})
                name = meta.get("name", f"Cam {ext_id:02d}")
                area = meta.get("area", "")
                feature = meta.get("feature", "generic")

                cur.execute(
                    """
                    INSERT INTO cameras
                      (warehouse_id, external_cam_id, name, area, feature_type, stream_url, is_active)
                    VALUES
                      (%s, %s, %s, %s, %s, %s, true)
                    ON CONFLICT (warehouse_id, external_cam_id)
                    DO UPDATE SET
                      name = EXCLUDED.name,
                      area = EXCLUDED.area,
                      feature_type = EXCLUDED.feature_type,
                      stream_url = EXCLUDED.stream_url,
                      is_active = true
                    RETURNING id
                    """,
                    (wh_id, int(ext_id), name, area, feature, path, ),
                )
                cam_id = str(cur.fetchone()["id"])
                cam_uuid_map[int(ext_id)] = cam_id

            conn.commit()
            return wh_id, cam_uuid_map