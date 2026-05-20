from typing import Dict
from psycopg import connect


def load_cam_uuid_map(dsn: str, warehouse_id: str) -> Dict[int, str]:
    """
    Returns: { external_cam_id: camera_uuid }
    """
    sql = """
    SELECT external_cam_id, id
    FROM cameras
    WHERE warehouse_id = %s AND external_cam_id IS NOT NULL
    """
    out: Dict[int, str] = {}
    with connect(dsn) as conn:
        with conn.cursor() as cur:
            cur.execute(sql, (str(warehouse_id),))
            for ext, cam_id in cur.fetchall():
                out[int(ext)] = str(cam_id)
    return out