# warehouse/api/auth_api.py — session login + SPA-friendly /me
from __future__ import annotations

import json

from django.contrib.auth import authenticate, login, logout
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt, ensure_csrf_cookie
from django.views.decorators.http import require_GET, require_POST

from warehouse.api.permissions import (
    auth_enforced,
    capabilities_for,
    display_name_for,
    get_profile_for_warehouse,
    _resolve_warehouse,
)
from warehouse.spa_bearer_middleware import issue_spa_token


@require_GET
def auth_status(request):
    """Public: lets the SPA know whether login is required (no session needed)."""
    return JsonResponse({"auth_enforced": bool(auth_enforced())})


def _empty_caps():
    return {
        "can_view_grid": False,
        "can_view_twin": False,
        "can_view_analytics": False,
        "can_manage_incidents": False,
        "can_manage_zones": False,
    }


@ensure_csrf_cookie
@require_GET
def auth_csrf(request):
    return JsonResponse({"ok": True})


@csrf_exempt
@require_POST
def auth_login(request):
    if not auth_enforced():
        return JsonResponse({"error": "auth_not_enforced"}, status=400)

    try:
        body = json.loads(request.body.decode("utf-8")) if request.body else {}
    except Exception:
        body = {}

    username = (body.get("username") or "").strip()
    password = body.get("password") or ""
    wh_id = (body.get("warehouse_id") or request.GET.get("warehouse_id") or "").strip() or None

    user = authenticate(request, username=username, password=password)
    if user is None:
        return JsonResponse({"error": "invalid_credentials"}, status=400)

    login(request, user)
    wh = _resolve_warehouse(wh_id)
    if user.is_superuser:
        caps = capabilities_for(user, wh) if wh else _empty_caps()
        return JsonResponse(
            {
                "ok": True,
                "authenticated": True,
                "auth_enforced": True,
                "spa_token": issue_spa_token(user.pk),
                "user": {
                    "username": user.username,
                    "email": user.email or "",
                    "display_name": display_name_for(user),
                },
                "warehouse": {"id": str(wh.id), "name": wh.name} if wh else None,
                "role": "superuser",
                "capabilities": caps,
            }
        )

    prof = get_profile_for_warehouse(user, wh) if wh else None
    if wh and prof is None:
        logout(request)
        return JsonResponse(
            {
                "error": "no_profile_for_warehouse",
                "detail": "In Django admin, add a Warehouse user profile: link this user to the same warehouse as VITE_WAREHOUSE_ID (or use a superuser account).",
            },
            status=403,
        )

    caps = capabilities_for(user, wh) if wh else _empty_caps()
    role = prof.role if prof else None

    return JsonResponse(
        {
            "ok": True,
            "authenticated": True,
            "auth_enforced": True,
            "spa_token": issue_spa_token(user.pk),
            "user": {
                "username": user.username,
                "email": user.email or "",
                "display_name": display_name_for(user),
            },
            "warehouse": {"id": str(wh.id), "name": wh.name} if wh else None,
            "role": role,
            "capabilities": caps,
        }
    )


@csrf_exempt
@require_POST
def auth_logout(request):
    logout(request)
    return JsonResponse({"ok": True, "authenticated": False})


@require_GET
def auth_me(request):
    wh_id = request.GET.get("warehouse_id") or request.GET.get("warehouse")
    wh = _resolve_warehouse(wh_id)

    if not auth_enforced():
        caps = capabilities_for(request.user, wh) if wh else {
            "can_view_grid": True,
            "can_view_twin": True,
            "can_view_analytics": True,
            "can_manage_incidents": True,
            "can_manage_zones": True,
        }
        return JsonResponse(
            {
                "authenticated": bool(request.user.is_authenticated),
                "auth_enforced": False,
                "warehouse": {"id": str(wh.id), "name": wh.name} if wh else None,
                "capabilities": caps,
                "user": (
                    {
                        "username": request.user.username,
                        "email": request.user.email or "",
                        "display_name": display_name_for(request.user),
                    }
                    if request.user.is_authenticated
                    else None
                ),
                "role": None,
            }
        )

    if not request.user.is_authenticated:
        return JsonResponse(
            {
                "authenticated": False,
                "auth_enforced": True,
                "warehouse": {"id": str(wh.id), "name": wh.name} if wh else None,
                "capabilities": _empty_caps(),
                "user": None,
                "role": None,
            }
        )

    prof = get_profile_for_warehouse(request.user, wh) if wh else None
    if not request.user.is_superuser and wh and prof is None:
        return JsonResponse(
            {
                "error": "warehouse_access_denied",
                "auth_enforced": True,
                "authenticated": True,
                "warehouse": {"id": str(wh.id), "name": wh.name} if wh else None,
                "capabilities": _empty_caps(),
                "user": {
                    "username": request.user.username,
                    "email": request.user.email or "",
                    "display_name": display_name_for(request.user),
                },
                "role": None,
            },
            status=403,
        )

    caps = capabilities_for(request.user, wh) if wh else _empty_caps()
    role = "superuser" if request.user.is_superuser else (prof.role if prof else None)

    return JsonResponse(
        {
            "authenticated": True,
            "auth_enforced": True,
            "warehouse": {"id": str(wh.id), "name": wh.name} if wh else None,
            "capabilities": caps,
            "user": {
                "username": request.user.username,
                "email": request.user.email or "",
                "display_name": display_name_for(request.user),
            },
            "role": role,
        }
    )
