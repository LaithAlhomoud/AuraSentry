# control_plane/warehouse/api/analytics.py
from __future__ import annotations

from datetime import timedelta
from typing import Optional, Tuple

from django.db.models import Count, Q
from django.db.models.functions import TruncMinute, TruncHour, TruncDay
from django.http import JsonResponse
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET, require_POST
import json

from warehouse.models import Event, Camera, Warehouse
from warehouse.api.permissions import (
    actor_name_for_incident,
    apply_camera_scope_to_events_qs,
    auth_enforced,
    camera_allowed,
    capabilities_for,
    get_profile_for_warehouse,
    resolve_warehouse_for_request,
)

import uuid

def parse_cam_filter(cam_id_raw: str):
    """
    Returns tuple (camera_uuid, external_cam_id) where one is not None.
    cam_id can be UUID string or integer string.
    """
    if not cam_id_raw:
        return (None, None)

    s = str(cam_id_raw).strip()
    if s.lower() == "all":
        return (None, None)

    # Try UUID
    try:
        return (uuid.UUID(s), None)
    except Exception:
        pass

    # Try integer external id
    if s.isdigit():
        return (None, int(s))

    return (None, None)

def _parse_range(range_str: str) -> timedelta:
    """
    Supports: 15m, 60m, 24h, 7d, 30d
    """
    s = (range_str or "15m").strip().lower()

    try:
        if s.endswith("m"):
            return timedelta(minutes=int(s[:-1]))
        if s.endswith("h"):
            return timedelta(hours=int(s[:-1]))
        if s.endswith("d"):
            return timedelta(days=int(s[:-1]))
    except Exception:
        pass

    return timedelta(minutes=15)


def _bucket_kind_for_range(delta: timedelta) -> str:
    # minute for <= 6 hours, hour for <= 7 days, else day
    seconds = delta.total_seconds()
    if seconds <= 6 * 3600:
        return "minute"
    if seconds <= 7 * 24 * 3600:
        return "hour"
    return "day"


def _severity_bucket(sev: str) -> str:
    s = (sev or "").strip().lower()
    if s in ("critical", "high"):
        return "critical"
    if s in ("medium", "warning"):
        return "warning"
    if s in ("low", "info"):
        return "info"
    return "info"


def _compliance_score(events_total: int, critical: int, warning: int) -> int:
    """
    Executive KPI: weighted incident ratio.
    Tune whenever you want.
    """
    denom = max(1, events_total)
    # heavier penalty for critical
    ratio = (critical * 3 + warning * 1) / float(denom)  # ~0..3+
    score = 100 - ratio * 25.0
    if score < 0:
        score = 0
    if score > 100:
        score = 100
    return int(round(score))


def _severity_counts(qs):
    critical = qs.filter(severity__in=["critical", "high"]).count()
    warning = qs.filter(severity__in=["medium", "warning"]).count()
    info = qs.exclude(severity__in=["critical", "high", "medium", "warning"]).count()
    total = critical + warning + info
    return total, critical, warning, info


def _delta_payload(curr: int, prev: int) -> dict:
    if prev:
        pct = round((curr - prev) / prev * 100.0, 1)
    elif curr == 0:
        pct = 0.0
    else:
        pct = None
    return {
        "current": int(curr),
        "previous": int(prev),
        "delta": int(curr - prev),
        "delta_pct": pct,
    }


def _avg_seconds_event_to_stamp(qs, stamp_field: str, max_samples: int = 10000) -> Tuple[Optional[float], int]:
    """
    Average (stamp - event_ts) in seconds for rows where stamp is set.
    """
    null_kw = {f"{stamp_field}__isnull": True}
    rows = qs.exclude(**null_kw).values_list("event_ts", stamp_field)[:max_samples]
    vals = []
    for event_ts, stamp in rows:
        if not event_ts or not stamp:
            continue
        if stamp < event_ts:
            continue
        vals.append((stamp - event_ts).total_seconds())
    if not vals:
        return None, 0
    return sum(vals) / len(vals), len(vals)


def _avg_seconds_ack_to_resolve(qs, max_samples: int = 10000) -> Tuple[Optional[float], int]:
    rows = (
        qs.exclude(resolved_at__isnull=True)
        .exclude(acknowledged_at__isnull=True)
        .values_list("acknowledged_at", "resolved_at")[:max_samples]
    )
    vals = []
    for ack_at, res_at in rows:
        if not ack_at or not res_at or res_at < ack_at:
            continue
        vals.append((res_at - ack_at).total_seconds())
    if not vals:
        return None, 0
    return sum(vals) / len(vals), len(vals)


def _build_dashboard_qs(
    *,
    wh: Warehouse,
    request,
    cam_id: str,
    range_start,
    range_end,
    end_inclusive: bool,
):
    qs = Event.objects.filter(warehouse=wh, event_ts__gte=range_start)
    if end_inclusive:
        qs = qs.filter(event_ts__lte=range_end)
    else:
        qs = qs.filter(event_ts__lt=range_end)
    qs = apply_camera_scope_to_events_qs(qs, request.user, wh)

    if cam_id and str(cam_id).lower() != "all":
        cam_uuid, cam_external = parse_cam_filter(cam_id)
        cam = None
        if cam_uuid:
            cam = Camera.objects.filter(id=cam_uuid, warehouse=wh).first()
        elif cam_external is not None:
            cam = Camera.objects.filter(warehouse=wh, external_cam_id=cam_external).first()

        if cam:
            if auth_enforced() and not camera_allowed(request.user, wh, cam):
                qs = qs.none()
            else:
                qs = qs.filter(camera=cam)
        else:
            qs = qs.none()
    return qs


def _resolve_warehouse(warehouse_id: Optional[str]) -> Optional[Warehouse]:
    if warehouse_id:
        return Warehouse.objects.filter(id=warehouse_id).first()
    return Warehouse.objects.order_by("id").first()

def _event_to_dict(e: Event) -> dict:
    payload = e.payload or {}
    return {
        "id": str(e.id),
        "event_type": e.event_type,
        "severity": e.severity,
        "status": e.status,
        "event_ts": e.event_ts.isoformat() if e.event_ts else None,
        "created_at": e.created_at.isoformat() if e.created_at else None,

        "camera": {
            "id": str(e.camera_id) if e.camera_id else None,
            "name": getattr(e.camera, "name", None),
            "area": getattr(e.camera, "area", None),
            "external_cam_id": getattr(e.camera, "external_cam_id", None),
        },
        "warehouse": {
            "id": str(e.warehouse_id) if e.warehouse_id else None,
            "name": getattr(e.warehouse, "name", None),
        },

        "acknowledged_by": e.acknowledged_by,
        "acknowledged_at": e.acknowledged_at.isoformat() if e.acknowledged_at else None,
        "resolved_by": e.resolved_by,
        "resolved_at": e.resolved_at.isoformat() if e.resolved_at else None,
        "resolution_notes": e.resolution_notes,

        "snapshot_path": payload.get("snapshot_path"),
        "payload": payload,
    }

@require_GET
def dashboard(request):
    """
    GET /api/analytics/dashboard/?warehouse_id=<uuid>&range=15m&cam_id=all
    Response includes: KPIs + timeseries + by_type pie + top cameras.
    """
    range_str = request.GET.get("range", "15m")
    delta = _parse_range(range_str)

    cam_id = request.GET.get("cam_id", "all")
    warehouse_id = request.GET.get("warehouse_id") or request.GET.get("warehouse")

    wh, err = resolve_warehouse_for_request(request, warehouse_id)
    if err:
        return err

    if auth_enforced() and not capabilities_for(request.user, wh).get("can_view_analytics"):
        return JsonResponse({"error": "analytics_forbidden", "auth_enforced": True}, status=403)

    now = timezone.now()
    start = now - delta
    prev_start = now - 2 * delta

    base_qs = _build_dashboard_qs(
        wh=wh,
        request=request,
        cam_id=cam_id,
        range_start=start,
        range_end=now,
        end_inclusive=True,
    )
    prev_qs = _build_dashboard_qs(
        wh=wh,
        request=request,
        cam_id=cam_id,
        range_start=prev_start,
        range_end=start,
        end_inclusive=False,
    )

    total, critical, warning, info = _severity_counts(base_qs)
    pt, pc, pw, _pi = _severity_counts(prev_qs)

    # --- Top type ---
    top_type_row = (
        base_qs.values("event_type")
        .annotate(c=Count("id"))
        .order_by("-c")
        .first()
    )
    top_type = {"name": (top_type_row["event_type"] if top_type_row else "—"), "count": int(top_type_row["c"]) if top_type_row else 0}

    # --- Top cameras ---
    top_cams_rows = (
        base_qs.values("camera_id")
        .annotate(c=Count("id"))
        .order_by("-c")[:8]
    )
    cam_ids = [r["camera_id"] for r in top_cams_rows]
    cams_by_id = {str(c.id): c for c in Camera.objects.filter(id__in=cam_ids)}

    top_cameras = []
    for r in top_cams_rows:
        cid = str(r["camera_id"])
        cam_obj = cams_by_id.get(cid)
        top_cameras.append({
            "id": cid,  # UUID string
            "external_cam_id": getattr(cam_obj, "external_cam_id", None),
            "name": getattr(cam_obj, "name", None) or (f"Cam {getattr(cam_obj, 'external_cam_id', None) or cid}"),
            "count": int(r["c"]),
        })

    top_camera = top_cameras[0] if top_cameras else {"id": "—", "name": "—", "count": 0}

    # --- Pie by type ---
    by_type = list(
        base_qs.values("event_type")
        .annotate(value=Count("id"))
        .order_by("-value")
    )
    pie_by_type = [{"name": row["event_type"], "value": int(row["value"])} for row in by_type]

    # --- Timeseries ---
    bucket_kind = request.GET.get("bucket") or _bucket_kind_for_range(delta)
    if bucket_kind == "minute":
        trunc_fn = TruncMinute("event_ts")
    elif bucket_kind == "hour":
        trunc_fn = TruncHour("event_ts")
    else:
        bucket_kind = "day"
        trunc_fn = TruncDay("event_ts")

    # Aggregate total + critical + warning
    ts_rows = (
        base_qs.annotate(t=trunc_fn)
        .values("t")
        .annotate(
            total=Count("id"),
            critical=Count("id", filter=Q(severity__in=["critical", "high"])),
            warning=Count("id", filter=Q(severity__in=["medium", "warning"])),
        )
        .order_by("t")
    )

    points = []
    for row in ts_rows:
        t = row["t"]
        points.append({
            "t": t.isoformat(),
            "total": int(row["total"]),
            "critical": int(row["critical"]),
            "warning": int(row["warning"]),
        })

    compliance = _compliance_score(total, critical, warning)
    prev_compliance = _compliance_score(pt, pc, pw)

    comparison = {
        "previous_from": prev_start.isoformat(),
        "previous_to": start.isoformat(),
        "events_total": _delta_payload(total, pt),
        "critical": _delta_payload(critical, pc),
        "warning": _delta_payload(warning, pw),
        "compliance_score": {
            "current": int(compliance),
            "previous": int(prev_compliance),
            "delta": int(compliance - prev_compliance),
        },
    }

    workflow_funnel = {
        "new": base_qs.filter(status="new").count(),
        "acknowledged": base_qs.filter(status="acknowledged").count(),
        "resolved": base_qs.filter(status="resolved").count(),
    }

    mtta_sec, mtta_n = _avg_seconds_event_to_stamp(base_qs, "acknowledged_at")
    mttr_sec, mttr_n = _avg_seconds_event_to_stamp(base_qs, "resolved_at")
    a2r_sec, a2r_n = _avg_seconds_ack_to_resolve(base_qs)

    def _rnd_sec(x):
        if x is None:
            return None
        return round(float(x), 2)

    response_times = {
        "mtta_sec": _rnd_sec(mtta_sec),
        "mtta_sample": mtta_n,
        "mttr_sec": _rnd_sec(mttr_sec),
        "mttr_sample": mttr_n,
        "ack_to_resolve_sec": _rnd_sec(a2r_sec),
        "ack_to_resolve_sample": a2r_n,
    }

    hot_rows = list(
        base_qs.values("camera_id", "event_type")
        .annotate(c=Count("id"))
        .order_by("-c")[:12]
    )
    hot_cam_ids = [r["camera_id"] for r in hot_rows]
    hot_cams = {str(c.id): c for c in Camera.objects.filter(id__in=hot_cam_ids)}
    chronic_hotspots = []
    for r in hot_rows:
        cid = str(r["camera_id"])
        cam_obj = hot_cams.get(cid)
        chronic_hotspots.append({
            "camera_id": cid,
            "camera_name": getattr(cam_obj, "name", None)
            or (f"Cam {getattr(cam_obj, 'external_cam_id', None) or cid}"),
            "external_cam_id": getattr(cam_obj, "external_cam_id", None),
            "event_type": r["event_type"],
            "count": int(r["c"]),
        })

    return JsonResponse({
        "warehouse": {"id": str(wh.id)},
        "range": range_str,
        "bucket": bucket_kind,
        "from": start.isoformat(),
        "to": now.isoformat(),

        "kpis": {
            "events_total": int(total),
            "critical": int(critical),
            "warning": int(warning),
            "info": int(info),
            "compliance_score": int(compliance),
            "top_type": top_type,
            "top_camera": top_camera,
        },

        "comparison": comparison,
        "workflow_funnel": workflow_funnel,
        "response_times": response_times,
        "chronic_hotspots": chronic_hotspots,

        "series": {
            "timeseries": points,
            "pie_by_type": pie_by_type,
            "top_cameras": top_cameras,
        },
    })

@require_GET
def incidents(request):
    """
    GET /api/incidents/?status=new&limit=50
    Optional params:
      - status = new | acknowledged | resolved
      - cam_id = all | UUID | external camera id
      - limit = number
      - warehouse_id = UUID
    """
    warehouse_id = request.GET.get("warehouse_id") or request.GET.get("warehouse")
    status = request.GET.get("status")
    cam_id = request.GET.get("cam_id", "all")

    try:
        limit = int(request.GET.get("limit", 50))
    except Exception:
        limit = 50

    wh, err = resolve_warehouse_for_request(request, warehouse_id)
    if err:
        return err

    qs = Event.objects.filter(warehouse=wh).select_related("camera", "warehouse").order_by("-event_ts")
    qs = apply_camera_scope_to_events_qs(qs, request.user, wh)

    if status in {"new", "acknowledged", "resolved"}:
        qs = qs.filter(status=status)

    if cam_id and str(cam_id).lower() != "all":
        cam_uuid, cam_external = parse_cam_filter(cam_id)

        cam = None
        if cam_uuid:
            cam = Camera.objects.filter(id=cam_uuid, warehouse=wh).first()
        elif cam_external is not None:
            cam = Camera.objects.filter(warehouse=wh, external_cam_id=cam_external).first()

        if cam:
            if auth_enforced() and not camera_allowed(request.user, wh, cam):
                qs = qs.none()
            else:
                qs = qs.filter(camera=cam)
        else:
            qs = qs.none()

    rows = [_event_to_dict(e) for e in qs[:limit]]
    return JsonResponse({"incidents": rows})


@require_GET
def events(request):
    """
    GET /api/analytics/events/?range=24h&cam_id=all&limit=2000&warehouse_id=<uuid>
    Returns raw event rows for reporting/export.
    """
    range_str = request.GET.get("range", "24h")
    delta = _parse_range(range_str)

    cam_id = request.GET.get("cam_id", "all")
    warehouse_id = request.GET.get("warehouse_id") or request.GET.get("warehouse")

    try:
        limit = int(request.GET.get("limit", 2000))
    except Exception:
        limit = 2000

    limit = max(1, min(limit, 20000))

    wh, err = resolve_warehouse_for_request(request, warehouse_id)
    if err:
        return err

    if auth_enforced() and not capabilities_for(request.user, wh).get("can_view_analytics"):
        return JsonResponse({"error": "analytics_forbidden", "auth_enforced": True}, status=403)

    now = timezone.now()
    start = now - delta

    qs = Event.objects.filter(warehouse=wh, event_ts__gte=start, event_ts__lte=now).select_related("camera", "warehouse")
    qs = apply_camera_scope_to_events_qs(qs, request.user, wh)

    if cam_id and str(cam_id).lower() != "all":
        cam_uuid, cam_external = parse_cam_filter(cam_id)

        cam = None
        if cam_uuid:
            cam = Camera.objects.filter(id=cam_uuid, warehouse=wh).first()
        elif cam_external is not None:
            cam = Camera.objects.filter(warehouse=wh, external_cam_id=cam_external).first()

        if cam:
            if auth_enforced() and not camera_allowed(request.user, wh, cam):
                qs = qs.none()
            else:
                qs = qs.filter(camera=cam)
        else:
            qs = qs.none()

    rows = [_event_to_dict(e) for e in qs.order_by("-event_ts")[:limit]]
    return JsonResponse({
        "warehouse": {"id": str(wh.id), "name": getattr(wh, "name", None)},
        "range": range_str,
        "from": start.isoformat(),
        "to": now.isoformat(),
        "limit": limit,
        "events": rows,
    })

@csrf_exempt
@require_POST
def acknowledge_incident(request, event_id: str):
    """
    POST /api/incidents/<event_id>/acknowledge/
    Body:
    {
      "by": "Laith"
    }
    """
    try:
        event = Event.objects.select_related("camera", "warehouse").get(id=event_id)
    except Event.DoesNotExist:
        return JsonResponse({"error": "event_not_found"}, status=404)

    wh = event.warehouse
    if auth_enforced():
        if not request.user.is_authenticated:
            return JsonResponse({"error": "authentication_required"}, status=401)
        if not request.user.is_superuser and not get_profile_for_warehouse(request.user, wh):
            return JsonResponse({"error": "warehouse_access_denied"}, status=403)
        caps = capabilities_for(request.user, wh)
        if not caps.get("can_manage_incidents"):
            return JsonResponse({"error": "incident_action_forbidden"}, status=403)
        if not camera_allowed(request.user, wh, event.camera):
            return JsonResponse({"error": "camera_access_denied"}, status=403)

    try:
        body = json.loads(request.body.decode("utf-8")) if request.body else {}
    except Exception:
        body = {}

    by = actor_name_for_incident(request, body.get("by") or "")

    if event.status == "resolved":
        return JsonResponse({"error": "already_resolved"}, status=400)

    event.status = "acknowledged"
    event.acknowledged_by = by
    event.acknowledged_at = timezone.now()
    event.save(update_fields=["status", "acknowledged_by", "acknowledged_at"])

    return JsonResponse({"ok": True, "incident": _event_to_dict(event)})

@csrf_exempt
@require_POST
def resolve_incident(request, event_id: str):
    """
    POST /api/incidents/<event_id>/resolve/
    Body:
    {
      "by": "Laith",
      "notes": "Supervisor reviewed situation and cleared area."
    }
    """
    try:
        event = Event.objects.select_related("camera", "warehouse").get(id=event_id)
    except Event.DoesNotExist:
        return JsonResponse({"error": "event_not_found"}, status=404)

    wh = event.warehouse
    if auth_enforced():
        if not request.user.is_authenticated:
            return JsonResponse({"error": "authentication_required"}, status=401)
        if not request.user.is_superuser and not get_profile_for_warehouse(request.user, wh):
            return JsonResponse({"error": "warehouse_access_denied"}, status=403)
        caps = capabilities_for(request.user, wh)
        if not caps.get("can_manage_incidents"):
            return JsonResponse({"error": "incident_action_forbidden"}, status=403)
        if not camera_allowed(request.user, wh, event.camera):
            return JsonResponse({"error": "camera_access_denied"}, status=403)

    try:
        body = json.loads(request.body.decode("utf-8")) if request.body else {}
    except Exception:
        body = {}

    by = actor_name_for_incident(request, body.get("by") or "")
    notes = (body.get("notes") or "").strip()

    was_new = (event.status == "new" and not event.acknowledged_at)

    event.status = "resolved"
    event.resolved_by = by
    event.resolved_at = timezone.now()

    if was_new:
        event.acknowledged_by = by
        event.acknowledged_at = timezone.now()

    event.resolution_notes = notes
    event.save(update_fields=[
        "status",
        "resolved_by",
        "resolved_at",
        "acknowledged_by",
        "acknowledged_at",
        "resolution_notes",
    ])

    return JsonResponse({"ok": True, "incident": _event_to_dict(event)})