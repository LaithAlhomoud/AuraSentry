# poc/backend/services/django_camera_config.py
from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import Dict, Any, List, Optional

from poc.backend.config.runtime import RuntimeConfig, DEFAULT_RUNTIME_CONFIG


def _deep_merge(a: Dict[str, Any], b: Dict[str, Any]) -> Dict[str, Any]:
    """Deep-merge b into a (returns new dict)."""
    out = dict(a)
    for k, v in (b or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _deep_merge(out[k], v)
        else:
            out[k] = v
    return out


def _ensure_django_on_path() -> None:
    """
    Make sure the Django project folder (Aurasafety/control_plane) is importable
    when running FastAPI from the repo root.
    """
    here = Path(__file__).resolve()
    # .../poc/backend/services/django_camera_config.py -> repo root is 4 parents up usually
    repo_root = here.parents[4]  # adjust if your structure differs
    control_plane_dir = repo_root / "control_plane"
    if str(control_plane_dir) not in sys.path:
        sys.path.insert(0, str(control_plane_dir))
    if str(repo_root) not in sys.path:
        sys.path.insert(0, str(repo_root))


def load_camera_snapshot_from_django(
    warehouse_id: Optional[str],
    settings_module: str = "control_plane.settings",
) -> Dict[int, Dict[str, Any]]:
    """
    Returns:
      {
        external_cam_id(int): {
          "path": stream_url,
          "meta": {name, area, feature},
          "config": RuntimeConfig
        },
        ...
      }
    """
    _ensure_django_on_path()
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", settings_module)

    import django
    django.setup()

    from warehouse.models import Warehouse, Camera, Zone, RuleConfig  # Django app "warehouse"

    wh = None
    if warehouse_id:
        wh = Warehouse.objects.filter(id=warehouse_id).first()
    if wh is None:
        wh = Warehouse.objects.order_by("created_at").first()

    if wh is None:
        return {}

    cams = (
        Camera.objects
        .filter(warehouse=wh, is_active=True)
        .exclude(external_cam_id__isnull=True)
        .order_by("external_cam_id")
    )

    out: Dict[int, Dict[str, Any]] = {}

    for cam in cams:
        external_id = int(cam.external_cam_id)

        # ---- zones ----
        zones_qs = Zone.objects.filter(camera=cam, is_active=True)
        zones_list: List[Dict[str, Any]] = []
        for z in zones_qs:
            zones_list.append({
                "name": z.name,
                "zone_type": z.zone_type,
                "shape": z.shape,
            })

        # ---- rule config override ----
        rc = RuleConfig.objects.filter(camera=cam).first()
        override = (rc.config if rc and isinstance(rc.config, dict) else {})

        base = DEFAULT_RUNTIME_CONFIG.model_dump()
        merged = _deep_merge(base, override)

        # attach zones to config dict
        merged["zones"] = zones_list

        cfg = RuntimeConfig.model_validate(merged)

        out[external_id] = {
            "path": cam.stream_url or "",
            "meta": {
                "name": cam.name,
                "area": cam.area or "",
                "feature": cam.feature_type or "generic",
            },
            "config": cfg,
        }

    return out
