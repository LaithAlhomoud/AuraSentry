import uuid
from django.db import models


class Warehouse(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=200)
    location = models.JSONField(null=True, blank=True)
    # Twin / floor map: world XZ extent for mapping normalized 2D shapes -> 3D positions.
    twin_map_extent = models.JSONField(default=dict, blank=True)
    twin_floor_image_url = models.TextField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "warehouses"

    def __str__(self):
        return self.name


class Camera(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    warehouse = models.ForeignKey(Warehouse, on_delete=models.CASCADE, related_name="cameras")
    external_cam_id = models.IntegerField(null=True, blank=True)  # your 1..6 id
    name = models.CharField(max_length=120)
    area = models.CharField(max_length=120, null=True, blank=True)
    feature_type = models.CharField(max_length=50)  # forklift/pallet/ppe/generic
    stream_url = models.TextField(null=True, blank=True)
    is_active = models.BooleanField(default=True)

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "cameras"
        constraints = [
            models.UniqueConstraint(
                fields=["warehouse", "external_cam_id"],
                name="uniq_camera_warehouse_external_id"
            )
        ]

    def __str__(self):
        return f"{self.name} ({self.feature_type})"


class TwinFloorArea(models.Model):
    """
    Named floor region for the digital twin. Match TwinFloorArea.name to Camera.area (case-insensitive in the SPA).
    map_shape is normalized rect on the floor plan; twin_bounds is world-space XZ for spawning detections.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    warehouse = models.ForeignKey(Warehouse, on_delete=models.CASCADE, related_name="twin_floor_areas")
    name = models.CharField(max_length=120)
    map_shape = models.JSONField(default=dict, blank=True)
    twin_bounds = models.JSONField(null=True, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "twin_floor_areas"
        constraints = [
            models.UniqueConstraint(
                fields=["warehouse", "name"],
                name="uniq_twin_floor_area_warehouse_name",
            ),
        ]

    def __str__(self):
        return f"{self.name} ({self.warehouse.name})"

    def save(self, *args, **kwargs):
        from warehouse.twin_layout import bounds_from_rect_shape, merged_extent, normalize_bounds

        if self.map_shape and isinstance(self.map_shape, dict) and self.map_shape:
            computed = bounds_from_rect_shape(self.map_shape, merged_extent(self.warehouse))
            if computed is not None:
                self.twin_bounds = computed
        if self.twin_bounds is not None:
            norm = normalize_bounds(self.twin_bounds)
            if norm is not None:
                self.twin_bounds = norm
        super().save(*args, **kwargs)


class Zone(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    camera = models.ForeignKey(Camera, on_delete=models.CASCADE, related_name="zones")

    name = models.CharField(max_length=120)
    zone_type = models.CharField(max_length=50, default="rect")  # rect/polygon later
    shape = models.JSONField()  # normalized coords; e.g. {"x1":0.1,"y1":0.1,"x2":0.9,"y2":0.9}

    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "zones"

    def __str__(self):
        return f"{self.name} ({self.camera.name})"

class SupervisorContact(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    warehouse = models.ForeignKey(
        Warehouse,
        on_delete=models.CASCADE,
        related_name="supervisor_contacts",
    )

    name = models.CharField(max_length=120)
    email = models.EmailField()
    is_active = models.BooleanField(default=True)

    camera = models.ForeignKey(
        Camera,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="supervisor_contacts",
    )

    min_severity = models.CharField(max_length=20, default="high")  # low/medium/high/critical
    notify_for = models.JSONField(default=list, blank=True)  # [] = all event types

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "supervisor_contacts"
        indexes = [
            models.Index(fields=["warehouse", "is_active"], name="sup_wh_active_idx"),
        ]

    def __str__(self):
        return f"{self.name} <{self.email}>"


class WarehouseUserProfile(models.Model):
    """
    Links a Django User to a Warehouse with role, optional camera scope, and UI caps.
    When allowed_cameras is empty: user may access all cameras in that warehouse
    (for non–warehouse-admin roles). Warehouse admins always see every camera.
    """

    ROLE_WAREHOUSE_ADMIN = "warehouse_admin"
    ROLE_OPERATOR = "operator"
    ROLE_VIEWER = "viewer"
    ROLE_CHOICES = [
        (ROLE_WAREHOUSE_ADMIN, "Warehouse admin"),
        (ROLE_OPERATOR, "Operator"),
        (ROLE_VIEWER, "Viewer"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        "auth.User",
        on_delete=models.CASCADE,
        related_name="warehouse_profiles",
    )
    warehouse = models.ForeignKey(
        Warehouse,
        on_delete=models.CASCADE,
        related_name="user_profiles",
    )
    role = models.CharField(max_length=32, choices=ROLE_CHOICES, default=ROLE_OPERATOR)

    allowed_cameras = models.ManyToManyField(
        Camera,
        blank=True,
        related_name="scoped_users",
        help_text="If empty: all cameras in this warehouse (for operator/viewer).",
    )

    can_view_grid = models.BooleanField(default=True)
    can_view_twin = models.BooleanField(default=True)
    can_view_analytics = models.BooleanField(default=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "warehouse_user_profiles"
        constraints = [
            models.UniqueConstraint(fields=["user", "warehouse"], name="uniq_user_warehouse_profile"),
        ]
        indexes = [
            models.Index(fields=["warehouse", "role"], name="whuprof_wh_role_idx"),
        ]

    def __str__(self):
        return f"{self.user.username} @ {self.warehouse.name} ({self.role})"


class RuleConfig(models.Model):
    """
    Flexible per-camera config. This is how we support *future* violation types
    without changing schema constantly.
    """
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    camera = models.OneToOneField(Camera, on_delete=models.CASCADE, related_name="rule_config")

    config = models.JSONField(default=dict)  # your runtime config dict (min dist, dwell, required PPE, etc)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "rule_configs"

    def __str__(self):
        return f"RuleConfig({self.camera.name})"


class Event(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    warehouse = models.ForeignKey(Warehouse, on_delete=models.CASCADE)
    camera = models.ForeignKey(Camera, on_delete=models.CASCADE)

    event_type = models.CharField(max_length=120)   # grows forever; no enum
    severity = models.CharField(max_length=20)      # low/medium/high/critical
    event_ts = models.DateTimeField()               # when it happened
    payload = models.JSONField(default=dict)

    # --- Incident workflow fields ---
    status = models.CharField(
        max_length=20,
        default="new",
        choices=[
            ("new", "New"),
            ("acknowledged", "Acknowledged"),
            ("resolved", "Resolved"),
        ],
    )

    acknowledged_by = models.CharField(max_length=120, null=True, blank=True)
    acknowledged_at = models.DateTimeField(null=True, blank=True)

    resolved_by = models.CharField(max_length=120, null=True, blank=True)
    resolved_at = models.DateTimeField(null=True, blank=True)

    resolution_notes = models.TextField(null=True, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "events"
        indexes = [
            models.Index(fields=["warehouse", "event_ts"], name="events_wh_ts_idx"),
            models.Index(fields=["camera", "event_ts"], name="events_cam_ts_idx"),
            models.Index(fields=["event_type", "event_ts"], name="events_type_ts_idx"),
            models.Index(fields=["status", "event_ts"], name="events_status_ts_idx"),
        ]

    def __str__(self):
        return f"{self.event_type} ({self.severity})"