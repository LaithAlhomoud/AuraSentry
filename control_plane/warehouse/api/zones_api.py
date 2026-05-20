# warehouse/api/zones_api.py — CRUD helpers for camera zones (used by smart-warehouse zone editor)
from __future__ import annotations

import json
from typing import Any, Dict, Optional

from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET, require_http_methods

from warehouse.models import Camera, Warehouse, Zone, RuleConfig
from warehouse.api.permissions import (
    auth_enforced,
    camera_allowed,
    capabilities_for,
    get_profile_for_warehouse,
    resolve_warehouse_for_request,
)


def _resolve_warehouse(warehouse_id: Optional[str]) -> Optional[Warehouse]:
    if warehouse_id:
        return Warehouse.objects.filter(id=warehouse_id).first()
    return Warehouse.objects.order_by("id").first()


def _camera(warehouse: Warehouse, external_cam_id: int) -> Optional[Camera]:
    return Camera.objects.filter(warehouse=warehouse, external_cam_id=int(external_cam_id)).first()


def _deep_merge(a: Dict[str, Any], b: Dict[str, Any]) -> Dict[str, Any]:
    out = dict(a or {})
    for k, v in (b or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _deep_merge(out[k], v)
        else:
            out[k] = v
    return out


def _validate_shape(shape: Dict[str, Any]) -> Optional[str]:
    if not isinstance(shape, dict):
        return "shape must be an object"
    if "points" in shape:
        pts = shape.get("points") or []
        if len(pts) < 3:
            return "polygon needs at least 3 points"
        return None
    for k in ("x1", "y1", "x2", "y2"):
        if k not in shape:
            return f"rect shape missing {k}"
    return None


@require_GET
def zones_list(request):
    """
    GET /api/zones/?warehouse_id=<uuid>&external_cam_id=3
    """
    warehouse_id = request.GET.get("warehouse_id") or request.GET.get("warehouse")
    ext_raw = request.GET.get("external_cam_id") or request.GET.get("cam_id")
    if not warehouse_id or ext_raw is None:
        return JsonResponse({"error": "warehouse_id_and_external_cam_id_required"}, status=400)

    try:
        ext_id = int(ext_raw)
    except Exception:
        return JsonResponse({"error": "invalid_external_cam_id"}, status=400)

    wh, err = resolve_warehouse_for_request(request, warehouse_id)
    if err:
        return err

    cam = _camera(wh, ext_id)
    if not cam:
        return JsonResponse({"error": "camera_not_found"}, status=404)

    if auth_enforced() and not camera_allowed(request.user, wh, cam):
        return JsonResponse(
            {
                "error": "camera_access_denied",
                "detail": "Your account cannot access this camera in the selected warehouse profile.",
            },
            status=403,
        )

    rows = Zone.objects.filter(camera=cam, is_active=True).order_by("name")
    out = []
    for z in rows:
        out.append({
            "id": str(z.id),
            "name": z.name,
            "zone_type": z.zone_type,
            "shape": z.shape,
            "is_active": z.is_active,
        })
    return JsonResponse({"zones": out, "camera_id": str(cam.id), "external_cam_id": ext_id})


@require_http_methods(["POST", "OPTIONS"])
def zone_save(request):
    """
    POST /api/zones/save/
    JSON:
      - warehouse_id (uuid, required)
      - external_cam_id (int, required)
      - name (str, required)
      - zone_type (str, required) e.g. authorized_walkway
      - shape (object, required)
      - zone_id (uuid, optional) — if set, update existing row
    """
    if request.method == "OPTIONS":
        return JsonResponse({})

    try:
        body = json.loads(request.body.decode("utf-8")) if request.body else {}
    except Exception:
        return JsonResponse({"error": "invalid_json"}, status=400)

    warehouse_id = body.get("warehouse_id")
    ext_raw = body.get("external_cam_id")
    name = (body.get("name") or "").strip()
    zone_type = (body.get("zone_type") or "rect").strip()
    shape = body.get("shape")
    zone_id = body.get("zone_id")

    if not warehouse_id or ext_raw is None:
        return JsonResponse({"error": "warehouse_id_and_external_cam_id_required"}, status=400)
    if not name:
        return JsonResponse({"error": "name_required"}, status=400)
    if shape is None or not isinstance(shape, dict):
        return JsonResponse({"error": "shape_required"}, status=400)

    err = _validate_shape(shape)
    if err:
        return JsonResponse({"error": "invalid_shape", "detail": err}, status=400)

    try:
        ext_id = int(ext_raw)
    except Exception:
        return JsonResponse({"error": "invalid_external_cam_id"}, status=400)

    wh, err = resolve_warehouse_for_request(request, str(warehouse_id))
    if err:
        return err

    cam = _camera(wh, ext_id)
    if not cam:
        return JsonResponse({"error": "camera_not_found"}, status=404)

    if auth_enforced():
        if not capabilities_for(request.user, wh).get("can_manage_zones"):
            return JsonResponse(
                {
                    "error": "zone_manage_forbidden",
                    "detail": "Calibration save needs zone/config management permission (Warehouse admin).",
                },
                status=403,
            )
        if not camera_allowed(request.user, wh, cam):
            return JsonResponse(
                {
                    "error": "camera_access_denied",
                    "detail": "Your account cannot access this camera in the selected warehouse profile.",
                },
                status=403,
            )

    if zone_id:
        try:
            z = Zone.objects.get(id=zone_id, camera=cam)
        except Zone.DoesNotExist:
            return JsonResponse({"error": "zone_not_found"}, status=404)
        z.name = name
        z.zone_type = zone_type
        z.shape = shape
        z.save(update_fields=["name", "zone_type", "shape"])
        return JsonResponse({"ok": True, "zone": {"id": str(z.id), "name": z.name, "zone_type": z.zone_type, "shape": z.shape}})

    z = Zone.objects.create(
        camera=cam,
        name=name,
        zone_type=zone_type,
        shape=shape,
        is_active=True,
    )
    return JsonResponse({"ok": True, "zone": {"id": str(z.id), "name": z.name, "zone_type": z.zone_type, "shape": z.shape}})


@require_http_methods(["POST", "OPTIONS"])
def zone_delete(request, zone_id: str):
    if request.method == "OPTIONS":
        return JsonResponse({})
    try:
        z = Zone.objects.select_related("camera", "camera__warehouse").get(id=zone_id)
    except Zone.DoesNotExist:
        return JsonResponse({"error": "zone_not_found"}, status=404)

    wh = z.camera.warehouse
    if auth_enforced():
        if not request.user.is_authenticated:
            return JsonResponse({"error": "authentication_required"}, status=401)
        if not request.user.is_superuser and not get_profile_for_warehouse(request.user, wh):
            return JsonResponse({"error": "warehouse_access_denied"}, status=403)
        if not capabilities_for(request.user, wh).get("can_manage_zones"):
            return JsonResponse({"error": "zone_manage_forbidden"}, status=403)
        if not camera_allowed(request.user, wh, z.camera):
            return JsonResponse({"error": "camera_access_denied"}, status=403)

    z.is_active = False
    z.save(update_fields=["is_active"])
    return JsonResponse({"ok": True})


@require_GET
def rule_config_get(request):
    """
    GET /api/rule-config/?warehouse_id=<uuid>&external_cam_id=3
    Returns camera RuleConfig.config (or {} if missing).
    """
    warehouse_id = request.GET.get("warehouse_id") or request.GET.get("warehouse")
    ext_raw = request.GET.get("external_cam_id") or request.GET.get("cam_id")
    if not warehouse_id or ext_raw is None:
        return JsonResponse({"error": "warehouse_id_and_external_cam_id_required"}, status=400)
    try:
        ext_id = int(ext_raw)
    except Exception:
        return JsonResponse({"error": "invalid_external_cam_id"}, status=400)

    wh, err = resolve_warehouse_for_request(request, str(warehouse_id))
    if err:
        return err
    cam = _camera(wh, ext_id)
    if not cam:
        return JsonResponse({"error": "camera_not_found"}, status=404)
    if auth_enforced() and not camera_allowed(request.user, wh, cam):
        return JsonResponse({"error": "camera_access_denied"}, status=403)

    rc = RuleConfig.objects.filter(camera=cam).first()
    cfg = rc.config if rc and isinstance(rc.config, dict) else {}
    return JsonResponse({"ok": True, "config": cfg, "camera_id": str(cam.id), "external_cam_id": ext_id})


@csrf_exempt
@require_http_methods(["POST", "OPTIONS"])
def rule_config_save(request):
    """
    POST /api/rule-config/save/
    JSON:
      - warehouse_id (required)
      - external_cam_id (required)
      - patch (dict, required) : deep merged into RuleConfig.config
    """
    if request.method == "OPTIONS":
        return JsonResponse({})
    try:
        body = json.loads(request.body.decode("utf-8")) if request.body else {}
    except Exception:
        return JsonResponse({"error": "invalid_json"}, status=400)

    warehouse_id = body.get("warehouse_id")
    ext_raw = body.get("external_cam_id")
    patch = body.get("patch")
    if not warehouse_id or ext_raw is None:
        return JsonResponse({"error": "warehouse_id_and_external_cam_id_required"}, status=400)
    if not isinstance(patch, dict):
        return JsonResponse({"error": "patch_required"}, status=400)
    try:
        ext_id = int(ext_raw)
    except Exception:
        return JsonResponse({"error": "invalid_external_cam_id"}, status=400)

    wh, err = resolve_warehouse_for_request(request, str(warehouse_id))
    if err:
        return err
    cam = _camera(wh, ext_id)
    if not cam:
        return JsonResponse({"error": "camera_not_found"}, status=404)

    if auth_enforced():
        caps = capabilities_for(request.user, wh)
        # Calibration/config can be managed by zone managers OR incident operators.
        if not (caps.get("can_manage_zones") or caps.get("can_manage_incidents")):
            return JsonResponse(
                {
                    "error": "config_manage_forbidden",
                    "detail": "Calibration save requires operator/admin permission for this warehouse.",
                },
                status=403,
            )
        if not camera_allowed(request.user, wh, cam):
            return JsonResponse(
                {
                    "error": "camera_access_denied",
                    "detail": "Your account cannot access this camera in the selected warehouse profile.",
                },
                status=403,
            )

    rc, _ = RuleConfig.objects.get_or_create(camera=cam, defaults={"config": {}})
    current = rc.config if isinstance(rc.config, dict) else {}
    rc.config = _deep_merge(current, patch)
    rc.save(update_fields=["config", "updated_at"])
    return JsonResponse({"ok": True, "config": rc.config})
