from django.contrib import admin
from .models import (
    Warehouse,
    Camera,
    Zone,
    TwinFloorArea,
    RuleConfig,
    Event,
    SupervisorContact,
    WarehouseUserProfile,
)

@admin.register(Warehouse)
class WarehouseAdmin(admin.ModelAdmin):
    list_display = ("name", "id", "created_at")
    search_fields = ("name",)

@admin.register(Camera)
class CameraAdmin(admin.ModelAdmin):
    list_display = ("name", "feature_type", "area", "external_cam_id", "warehouse", "is_active")
    list_filter = ("feature_type", "is_active")
    search_fields = ("name", "area")

@admin.register(Zone)
class ZoneAdmin(admin.ModelAdmin):
    list_display = ("name", "camera", "zone_type", "is_active")
    list_filter = ("zone_type", "is_active")
    search_fields = ("name",)


@admin.register(TwinFloorArea)
class TwinFloorAreaAdmin(admin.ModelAdmin):
    list_display = ("name", "warehouse", "is_active", "updated_at")
    list_filter = ("warehouse", "is_active")
    search_fields = ("name",)
    readonly_fields = ("created_at", "updated_at")

@admin.register(RuleConfig)
class RuleConfigAdmin(admin.ModelAdmin):
    list_display = ("camera", "updated_at")

@admin.register(Event)
class EventAdmin(admin.ModelAdmin):
    list_display = (
        "event_type",
        "severity",
        "status",
        "camera",
        "warehouse",
        "event_ts",
        "acknowledged_by",
        "resolved_by",
    )

    list_filter = (
        "severity",
        "status",
        "event_type",
        "camera",
        "warehouse",
    )

    search_fields = (
        "event_type",
        "acknowledged_by",
        "resolved_by",
    )

    readonly_fields = (
        "created_at",
        "event_ts",
        "warehouse",
        "camera",
        "payload",
    )

    date_hierarchy = "event_ts"

    ordering = ("-event_ts",)

    fieldsets = (
        ("Event Info", {
            "fields": (
                "event_type",
                "severity",
                "status",
                "camera",
                "warehouse",
                "event_ts",
            )
        }),

        ("Incident Workflow", {
            "fields": (
                "acknowledged_by",
                "acknowledged_at",
                "resolved_by",
                "resolved_at",
                "resolution_notes",
            )
        }),

        ("Payload / Evidence", {
            "fields": ("payload",)
        }),
    )

@admin.register(SupervisorContact)
class SupervisorContactAdmin(admin.ModelAdmin):
    list_display = ("name", "email", "warehouse", "camera", "min_severity", "is_active")
    list_filter = ("warehouse", "camera", "min_severity", "is_active")
    search_fields = ("name", "email")


@admin.register(WarehouseUserProfile)
class WarehouseUserProfileAdmin(admin.ModelAdmin):
    list_display = ("user", "warehouse", "role", "updated_at")
    list_filter = ("role", "warehouse")
    search_fields = ("user__username", "user__email", "warehouse__name")
    filter_horizontal = ("allowed_cameras",)
    raw_id_fields = ("user",)