from typing import Dict, Any, List
from psycopg import connect
from psycopg.rows import dict_row


def get_rule_config(dsn: str, warehouse_id: str, external_cam_id: int) -> Dict[str, Any]:
    """
    Returns RuleConfig.config for a camera, or {} if missing.
    """
    sql = """
    SELECT rc.config
    FROM rule_configs rc
    JOIN cameras c ON c.id = rc.camera_id
    WHERE c.warehouse_id = %s AND c.external_cam_id = %s
    LIMIT 1
    """
    with connect(dsn) as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute(sql, (str(warehouse_id), int(external_cam_id)))
            row = cur.fetchone()
            if not row:
                return {}
            return row["config"] or {}


def get_zones(dsn: str, warehouse_id: str, external_cam_id: int) -> List[Dict[str, Any]]:
    """
    Returns active zones for a camera:
      [{id, name, zone_type, shape}]
    """
    sql = """
    SELECT z.id, z.name, z.zone_type, z.shape
    FROM zones z
    JOIN cameras c ON c.id = z.camera_id
    WHERE c.warehouse_id = %s AND c.external_cam_id = %s AND z.is_active = TRUE
    ORDER BY z.created_at ASC
    """
    with connect(dsn) as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute(sql, (str(warehouse_id), int(external_cam_id)))
            return list(cur.fetchall())