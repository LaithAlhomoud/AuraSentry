# control_plane/warehouse/api/urls.py
from django.urls import path

from warehouse.api.auth_api import auth_csrf, auth_login, auth_logout, auth_me, auth_status
from warehouse.api.analytics import (
    dashboard,
    events,
    incidents,
    acknowledge_incident,
    resolve_incident,
)
from warehouse.api.zones_api import zones_list, zone_save, zone_delete, rule_config_get, rule_config_save
from warehouse.api.twin_api import twin_layout, twin_area_save, twin_area_delete, twin_floor_image

urlpatterns = [
    path("auth/status/", auth_status, name="auth-status"),
    path("auth/csrf/", auth_csrf, name="auth-csrf"),
    path("auth/login/", auth_login, name="auth-login"),
    path("auth/logout/", auth_logout, name="auth-logout"),
    path("auth/me/", auth_me, name="auth-me"),
    path("analytics/dashboard/", dashboard, name="analytics-dashboard"),
    path("analytics/events/", events, name="analytics-events"),
    path("incidents/", incidents, name="incidents"),
    path("incidents/<uuid:event_id>/acknowledge/", acknowledge_incident, name="incident-acknowledge"),
    path("incidents/<uuid:event_id>/resolve/", resolve_incident, name="incident-resolve"),
    path("zones/", zones_list, name="zones-list"),
    path("zones/save/", zone_save, name="zones-save"),
    path("zones/<uuid:zone_id>/delete/", zone_delete, name="zones-delete"),
    path("rule-config/", rule_config_get, name="rule-config-get"),
    path("rule-config/save/", rule_config_save, name="rule-config-save"),
    path("twin/layout/", twin_layout, name="twin-layout"),
    path("twin/floor-image/", twin_floor_image, name="twin-floor-image"),
    path("twin/areas/save/", twin_area_save, name="twin-area-save"),
    path("twin/areas/<uuid:area_id>/delete/", twin_area_delete, name="twin-area-delete"),
]