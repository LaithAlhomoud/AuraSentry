# Signed bearer token for SPA API calls when session cookies are unreliable (Vite proxy, cross-host).
from __future__ import annotations

from django.conf import settings
from django.contrib.auth.models import User
from django.core import signing

_SALT = "aura-warehouse-spa-v1"
_MAX_AGE = 7 * 24 * 3600  # seconds


def issue_spa_token(user_id: int) -> str:
    return signing.dumps({"uid": int(user_id), "v": 1}, salt=_SALT)


def spa_user_id_from_token(token: str):
    if not token or not isinstance(token, str):
        return None
    try:
        data = signing.loads(token.strip(), salt=_SALT, max_age=_MAX_AGE)
        return int(data["uid"])
    except Exception:
        return None


class SpaBearerUserMiddleware:
    """After AuthenticationMiddleware: if Authorization: Bearer <signed>, set request.user."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if getattr(settings, "WAREHOUSE_AUTH_ENFORCE", False):
            authz = request.META.get("HTTP_AUTHORIZATION") or ""
            if isinstance(authz, str) and authz.startswith("Bearer "):
                uid = spa_user_id_from_token(authz[7:])
                if uid is not None:
                    user = User.objects.filter(pk=uid, is_active=True).first()
                    if user is not None:
                        request.user = user
        return self.get_response(request)
