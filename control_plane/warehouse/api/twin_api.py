# Digital twin floor areas: layout JSON for SPA + CRUD (name matches Camera.area).
from __future__ import annotations

import json
import mimetypes
import os
from urllib.parse import unquote
from typing import Any, Dict, Optional

from django.contrib.auth.models import User
from django.http import FileResponse, JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET, require_http_methods

from warehouse.models import TwinFloorArea, Warehouse
from warehouse.twin_layout import (
    bounds_from_rect_shape,
    merged_extent,
    normalize_bounds,
    validate_rect_shape,
)
from warehouse.api.permissions import auth_enforced, capabilities_for, resolve_warehouse_for_request
from warehouse.spa_bearer_middleware import spa_user_id_from_token


def _serialize_area(row: TwinFloorArea) -> Dict[str, Any]:
    return {
        "id": str(row.id),
        "name": row.name,
        "map_shape": row.map_shape or {},
        "twin_bounds": row.twin_bounds,
        "is_active": row.is_active,
    }


def _is_local_image_path(raw: str) -> bool:
    s = str(raw or "").strip()
    if not s:
        return False
    if s.lower().startswith("file://"):
        return True
    if len(s) >= 3 and s[1] == ":" and s[2] in ("\\", "/"):
        return True  # Windows absolute path: C:\... or C:/...
    if s.startswith("\\\\"):
        return True  # UNC path
    return False


def _to_local_fs_path(raw: str) -> str:
    s = str(raw or "").strip()
    if s.lower().startswith("file://"):
        s = unquote(s[7:])
        if len(s) >= 3 and s[0] == "/" and s[2] == ":":
            # file:///C:/foo.png -> C:/foo.png
            s = s[1:]
    return os.path.normpath(s)


def _floor_image_url_for_client(request, wh: Warehouse) -> str:
    raw = str(wh.twin_floor_image_url or "").strip()
    if not raw:
        return ""
    if _is_local_image_path(raw):
        return f"/api/twin/floor-image/?warehouse_id={wh.id}"
    return raw


def _try_auth_from_spa_token_query(request) -> None:
    """
    For <img src> requests where custom Authorization headers cannot be set.
    Accepts ?spa_token=<signed> and maps it to request.user when auth is enforced.
    """
    if not auth_enforced():
        return
    if getattr(request, "user", None) is not None and request.user.is_authenticated:
        return
    tok = (request.GET.get("spa_token") or "").strip()
    if not tok:
        return
    uid = spa_user_id_from_token(tok)
    if uid is None:
        return
    user = User.objects.filter(pk=uid, is_active=True).first()
    if user is not None:
        request.user = user


@require_GET
def twin_layout(request):
    """
    GET /api/twin/layout/?warehouse_id=<uuid>
    """
    warehouse_id = request.GET.get("warehouse_id") or request.GET.get("warehouse")
    wh, err = resolve_warehouse_for_request(request, str(warehouse_id) if warehouse_id else None)
    if err:
        return err

    ext = merged_extent(wh)
    qs = TwinFloorArea.objects.filter(warehouse=wh, is_active=True).order_by("name")
    areas = []
    for a in qs:
        if a.twin_bounds and normalize_bounds(a.twin_bounds):
            areas.append(_serialize_area(a))

    return JsonResponse(
        {
            "ok": True,
            "warehouse_id": str(wh.id),
            "map_extent": ext,
            "floor_image_url": _floor_image_url_for_client(request, wh),
            "areas": areas,
        }
    )


@require_GET
def twin_floor_image(request):
    """
    GET /api/twin/floor-image/?warehouse_id=<uuid>
    Serves Warehouse.twin_floor_image_url when it points to a local file path.
    """
    _try_auth_from_spa_token_query(request)
    warehouse_id = request.GET.get("warehouse_id") or request.GET.get("warehouse")
    wh, err = resolve_warehouse_for_request(request, str(warehouse_id) if warehouse_id else None)
    if err:
        return err

    raw = str(wh.twin_floor_image_url or "").strip()
    if not raw:
        return JsonResponse({"error": "floor_image_not_set"}, status=404)
    if not _is_local_image_path(raw):
        return JsonResponse({"error": "floor_image_not_local_path"}, status=400)

    fs_path = _to_local_fs_path(raw)
    if not os.path.exists(fs_path) or not os.path.isfile(fs_path):
        return JsonResponse({"error": "floor_image_file_not_found"}, status=404)

    ctype, _ = mimetypes.guess_type(fs_path)
    ctype = ctype or "application/octet-stream"
    return FileResponse(open(fs_path, "rb"), content_type=ctype)


@csrf_exempt
@require_http_methods(["POST", "OPTIONS"])
def twin_area_save(request):
    """
    POST /api/twin/areas/save/
    JSON:
      - warehouse_id (uuid, required)
      - name (str, required) — should match Camera.area for routing
      - map_shape (object, optional) — normalized rect x1,y1,x2,y2
      - twin_bounds (object, optional) — direct XZ box if no map_shape
      - area_id (uuid, optional) — update existing
    """
    if request.method == "OPTIONS":
        return JsonResponse({})

    try:
        body = json.loads(request.body.decode("utf-8")) if request.body else {}
    except Exception:
        return JsonResponse({"error": "invalid_json"}, status=400)

    warehouse_id = body.get("warehouse_id")
    name = (body.get("name") or "").strip()
    map_shape = body.get("map_shape")
    twin_bounds_raw = body.get("twin_bounds")
    area_id = body.get("area_id")

    if not warehouse_id:
        return JsonResponse({"error": "warehouse_id_required"}, status=400)
    if not name:
        return JsonResponse({"error": "name_required"}, status=400)

    wh, err = resolve_warehouse_for_request(request, str(warehouse_id))
    if err:
        return err

    if auth_enforced():
        if not capabilities_for(request.user, wh).get("can_manage_zones"):
            return JsonResponse(
                {
                    "error": "twin_area_manage_forbidden",
                    "detail": "Managing twin floor areas requires warehouse admin (zone management) permission.",
                },
                status=403,
            )

    extent = merged_extent(wh)
    twin_bounds: Optional[Dict[str, float]] = None

    if map_shape is not None:
        if not isinstance(map_shape, dict):
            return JsonResponse({"error": "invalid_map_shape"}, status=400)
        verr = validate_rect_shape(map_shape)
        if verr:
            return JsonResponse({"error": "invalid_map_shape", "detail": verr}, status=400)
        twin_bounds = bounds_from_rect_shape(map_shape, extent)
        if twin_bounds is None:
            return JsonResponse({"error": "map_shape_to_bounds_failed"}, status=400)
    elif twin_bounds_raw is not None:
        if not isinstance(twin_bounds_raw, dict):
            return JsonResponse({"error": "invalid_twin_bounds"}, status=400)
        twin_bounds = normalize_bounds(twin_bounds_raw)
        if twin_bounds is None:
            return JsonResponse({"error": "invalid_twin_bounds"}, status=400)
    else:
        return JsonResponse({"error": "map_shape_or_twin_bounds_required"}, status=400)

    if area_id:
        try:
            row = TwinFloorArea.objects.get(id=area_id, warehouse=wh)
        except TwinFloorArea.DoesNotExist:
            return JsonResponse({"error": "area_not_found"}, status=404)
        row.name = name
        if map_shape is not None:
            row.map_shape = map_shape
            row.twin_bounds = twin_bounds
        else:
            row.twin_bounds = twin_bounds
        row.is_active = True
        row.save()
        return JsonResponse({"ok": True, "area": _serialize_area(row)})

    row = TwinFloorArea.objects.create(
        warehouse=wh,
        name=name,
        map_shape=map_shape if isinstance(map_shape, dict) else {},
        twin_bounds=twin_bounds,
        is_active=True,
    )
    return JsonResponse({"ok": True, "area": _serialize_area(row)})


@csrf_exempt
@require_http_methods(["POST", "OPTIONS"])
def twin_area_delete(request, area_id: str):
    if request.method == "OPTIONS":
        return JsonResponse({})

    try:
        row = TwinFloorArea.objects.select_related("warehouse").get(id=area_id)
    except TwinFloorArea.DoesNotExist:
        return JsonResponse({"error": "area_not_found"}, status=404)

    wh = row.warehouse
    _, err = resolve_warehouse_for_request(request, str(wh.id))
    if err:
        return err

    if auth_enforced():
        if not capabilities_for(request.user, wh).get("can_manage_zones"):
            return JsonResponse({"error": "twin_area_manage_forbidden"}, status=403)

    row.is_active = False
    row.save(update_fields=["is_active", "updated_at"])
    return JsonResponse({"ok": True})
