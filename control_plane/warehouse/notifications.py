from __future__ import annotations

import time
from typing import Dict, Any, List

from django.core.mail import EmailMessage
from pathlib import Path
import mimetypes
from django.conf import settings

from warehouse.models import Event, SupervisorContact


SEVERITY_RANK = {
    "low": 1,
    "info": 1,
    "medium": 2,
    "warning": 2,
    "high": 3,
    "critical": 4,
}

# simple in-process cooldown cache for MVP
_LAST_SENT: Dict[str, float] = {}
EMAIL_COOLDOWN_S = 300  # 5 minutes


def _rank(sev: str) -> int:
    return SEVERITY_RANK.get((sev or "").strip().lower(), 1)


def _event_matches_supervisor(event: Event, sup: SupervisorContact) -> bool:
    if not sup.is_active:
        return False

    if sup.camera_id and sup.camera_id != event.camera_id:
        return False

    if _rank(event.severity) < _rank(sup.min_severity):
        return False

    notify_for = sup.notify_for or []
    if notify_for and event.event_type not in notify_for:
        return False

    return True


def _cooldown_key(event: Event, sup: SupervisorContact) -> str:
    return f"{sup.id}:{event.camera_id}:{event.event_type}"


def _should_send(event: Event, sup: SupervisorContact) -> bool:
    key = _cooldown_key(event, sup)
    now = time.time()
    last = _LAST_SENT.get(key, 0.0)
    if now - last < EMAIL_COOLDOWN_S:
        return False
    _LAST_SENT[key] = now
    return True


def _build_subject(event: Event) -> str:
    cam_name = getattr(event.camera, "name", "Unknown Camera")
    sev = (event.severity or "low").upper()
    return f"[{sev}] {event.event_type} detected - {cam_name}"


def _build_body(event: Event) -> str:
    wh_name = getattr(event.warehouse, "name", "Unknown Warehouse")
    cam_name = getattr(event.camera, "name", "Unknown Camera")
    area = getattr(event.camera, "area", "") or "N/A"
    payload = event.payload or {}

    lines: List[str] = [
        "A warehouse safety event has been detected.",
        "",
        f"Warehouse: {wh_name}",
        f"Camera: {cam_name}",
        f"Area: {area}",
        f"Event: {event.event_type}",
        f"Severity: {event.severity}",
        f"Time: {event.event_ts}",
        "",
        "Details:",
    ]

    for k, v in payload.items():
        lines.append(f"- {k}: {v}")

    lines.extend([
        "",
        "Please review this incident as soon as possible.",
        "",
        "Aura Safety",
    ])

    return "\n".join(lines)

def _attach_evidence_if_present(message: EmailMessage, event: Event) -> None:
    payload = event.payload or {}
    snapshot_path = payload.get("snapshot_path")

    if not snapshot_path:
        return

    try:
        p = Path(snapshot_path)
        if not p.exists() or not p.is_file():
            return

        mime_type, _ = mimetypes.guess_type(str(p))
        mime_type = mime_type or "application/octet-stream"

        with open(p, "rb") as f:
            message.attach(p.name, f.read(), mime_type)
    except Exception:
        # don't block email if attachment fails
        return

def notify_supervisors_for_event(event: Event) -> int:
    supervisors = SupervisorContact.objects.filter(
        warehouse=event.warehouse,
        is_active=True,
    ).select_related("camera")

    recipients = []
    for sup in supervisors:
        if _event_matches_supervisor(event, sup) and _should_send(event, sup):
            recipients.append(sup.email)

    if not recipients:
        return 0

    msg = EmailMessage(
        subject=_build_subject(event),
        body=_build_body(event),
        from_email=getattr(settings, "DEFAULT_FROM_EMAIL", None),
        to=recipients,
    )

    _attach_evidence_if_present(msg, event)
    msg.send(fail_silently=False)

    return len(recipients)