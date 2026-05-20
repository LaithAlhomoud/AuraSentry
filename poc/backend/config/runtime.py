# poc/backend/config/runtime.py
from typing import Dict, Any, List, Optional
from pydantic import BaseModel, Field


class ForkliftConfig(BaseModel):
    min_dist_fk_person_px: float = 140.0
    min_dist_fk_fk_px: float = 160.0
    max_speed_px_s: float = 250.0
    # Optional coarse calibration for world-speed estimation.
    speed_meters_per_px: float = 0.0
    # If set, overspeed checks prefer m/s (more interpretable than px/s).
    max_speed_m_s: Optional[float] = None
    # EMA smoothing for speed (0=no smoothing, 1=only newest sample).
    speed_smoothing_alpha: float = 0.35
    # Driver-person association heuristics (for proximity exclusion).
    driver_assoc_min_iou: float = 0.12
    driver_assoc_max_center_ratio: float = 0.50
    driver_assoc_ttl_s: float = 1.0
    # Optional perspective calibration for true ground-plane speed.
    # Either provide a direct homography matrix or point correspondences.
    ground_plane: Optional[Dict[str, Any]] = None


class PalletConfig(BaseModel):
    pallet_dwell_s: float = 20.0
    pallet_stationary_eps_px: float = 8.0
    pallet_time_multiplier: float = 1.0


class PPEConfig(BaseModel):
    ppe_required: Dict[str, bool] = Field(
        default_factory=lambda: {"helmet": True, "vest": True, "shoes": True}
    )
    ppe_entry_cooldown_s: float = 12.0


class WalkwayConfig(BaseModel):
    """Authorized pedestrian corridor: foot point must stay inside zone union (Django zones)."""

    enabled: bool = True


class RuntimeConfig(BaseModel):
    device: str = "cpu"
    imgsz: int = 640
    iou: float = 0.5

    forklift: ForkliftConfig = ForkliftConfig()
    pallet: PalletConfig = PalletConfig()
    ppe: PPEConfig = PPEConfig()
    walkway: WalkwayConfig = WalkwayConfig()

    # NEW: optional global-ish knobs used by CameraRunner
    pallet_forget_s: float = 6.0

    # NEW: zones loaded from Django (list of dicts)
    # example: [{"name":"Forklift Zone","zone_type":"rect","shape":{"x1":...}}]
    zones: List[Dict[str, Any]] = Field(default_factory=list)


DEFAULT_RUNTIME_CONFIG = RuntimeConfig()
