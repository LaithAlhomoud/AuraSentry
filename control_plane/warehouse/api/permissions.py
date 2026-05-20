# warehouse/api/permissions.py — warehouse-scoped access for API views
from __future__ import annotations

from typing import Any, Dict, Optional, Tuple

from django.conf import settings
from django.db.models import QuerySet
from django.http import HttpRequest, JsonResponse

from warehouse.models import Camera, Warehouse, WarehouseUserProfile


def _resolve_warehouse(warehouse_id: Optional[str]) -> Optional[Warehouse]:
    if warehouse_id:
        return Warehouse.objects.filter(id=warehouse_id).first()
    return Warehouse.objects.order_by("id").first()


def auth_enforced() -> bool:
    return bool(getattr(settings, "WAREHOUSE_AUTH_ENFORCE", False))


def display_name_for(user) -> str:
    if not user or not user.is_authenticated:
        return ""
    full = (getattr(user, "get_full_name", lambda: "")() or "").strip()
    return full or getattr(user, "username", "") or "User"


def actor_name_for_incident(request: HttpRequest, body_by: str) -> str:
    """Who to record on ack/resolve: logged-in display name when auth enforced, else legacy body string."""
    if auth_enforced() and request.user.is_authenticated:
        return display_name_for(request.user)
    s = (body_by or "Operator").strip()
    return s or "Operator"


def get_profile_for_warehouse(user, warehouse: Warehouse) -> Optional[WarehouseUserProfile]:
    if not user or not user.is_authenticated:
        return None
    return (
        WarehouseUserProfile.objects.filter(user=user, warehouse=warehouse)
        .prefetch_related("allowed_cameras")
        .first()
    )


def effective_cameras_qs(user, warehouse: Warehouse) -> QuerySet[Camera]:
    """Cameras this user may see for this warehouse. Empty queryset = no access."""
    if not auth_enforced():
        return Camera.objects.filter(warehouse=warehouse)
    if not user.is_authenticated:
        return Camera.objects.none()
    if user.is_superuser:
        return Camera.objects.filter(warehouse=warehouse)

    prof = get_profile_for_warehouse(user, warehouse)
    if not prof:
        return Camera.objects.none()
    if prof.role == WarehouseUserProfile.ROLE_WAREHOUSE_ADMIN:
        return Camera.objects.filter(warehouse=warehouse)

    allowed = prof.allowed_cameras.filter(warehouse=warehouse)
    if allowed.exists():
        return allowed
    return Camera.objects.filter(warehouse=warehouse)


def resolve_warehouse_for_request(request: HttpRequest, warehouse_id: Optional[str]) -> Tuple[Optional[Warehouse], Optional[JsonResponse]]:
    wh = _resolve_warehouse(warehouse_id)
    if not wh:
        return None, JsonResponse({"error": "warehouse_not_found"}, status=404)

    if not auth_enforced():
        return wh, None

    if not request.user.is_authenticated:
        return None, JsonResponse({"error": "authentication_required", "auth_enforced": True}, status=401)

    if request.user.is_superuser:
        return wh, None

    if not get_profile_for_warehouse(request.user, wh):
        return None, JsonResponse({"error": "warehouse_access_denied", "auth_enforced": True}, status=403)

    return wh, None


def camera_allowed(user, warehouse: Warehouse, camera: Camera) -> bool:
    return effective_cameras_qs(user, warehouse).filter(id=camera.id).exists()


def capabilities_for(user, warehouse: Warehouse) -> Dict[str, Any]:
    """Flags for SPA: tabs + incident/zone actions."""
    if not auth_enforced():
        return {
            "can_view_grid": True,
            "can_view_twin": True,
            "can_view_analytics": True,
            "can_manage_incidents": True,
            "can_manage_zones": True,
        }

    if not user.is_authenticated:
        return {
            "can_view_grid": False,
            "can_view_twin": False,
            "can_view_analytics": False,
            "can_manage_incidents": False,
            "can_manage_zones": False,
        }

    # Superusers always get full UI/API access; WarehouseUserProfile flags do not apply.
    if user.is_superuser:
        return {
            "can_view_grid": True,
            "can_view_twin": True,
            "can_view_analytics": True,
            "can_manage_incidents": True,
            "can_manage_zones": True,
        }

    prof = get_profile_for_warehouse(user, warehouse)
    if not prof:
        return {
            "can_view_grid": False,
            "can_view_twin": False,
            "can_view_analytics": False,
            "can_manage_incidents": False,
            "can_manage_zones": False,
        }

    role = prof.role
    is_admin = role == WarehouseUserProfile.ROLE_WAREHOUSE_ADMIN
    is_operator = role == WarehouseUserProfile.ROLE_OPERATOR
    is_viewer = role == WarehouseUserProfile.ROLE_VIEWER

    return {
        "can_view_grid": bool(prof.can_view_grid),
        "can_view_twin": bool(prof.can_view_twin),
        "can_view_analytics": bool(prof.can_view_analytics),
        "can_manage_incidents": is_admin or is_operator,
        "can_manage_zones": is_admin,
    }


def filter_queryset_by_cameras(qs: QuerySet, camera_ids: list) -> QuerySet:
    """Keep only events whose camera_id is in camera_ids; empty list => no rows."""
    if not camera_ids:
        return qs.none()
    return qs.filter(camera_id__in=camera_ids)


def apply_camera_scope_to_events_qs(qs, user, warehouse: Warehouse):
    """Restrict Event queryset to allowed cameras when auth is enforced."""
    if not auth_enforced():
        return qs
    ids = list(effective_cameras_qs(user, warehouse).values_list("id", flat=True))
    return filter_queryset_by_cameras(qs, ids)
