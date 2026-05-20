import os, uuid, shutil, threading
from pathlib import Path
from typing import Optional, Dict, Any
import time

from fastapi import FastAPI, UploadFile, File, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import StreamingResponse, JSONResponse

from ultralytics import YOLO

from poc.backend.pipelines.forklift import run_forklift_pipeline
from poc.backend.pipelines.pallet import run_pallet_pipeline
from poc.backend.pipelines.ppe import run_ppe_pipeline
from poc.backend.pipelines.common import ensure_dirs
from poc.backend.services.event_store import EventStore
from poc.backend.config.runtime import DEFAULT_RUNTIME_CONFIG
from poc.backend.services.camera_registry import CameraRegistry
from poc.backend.services.persistence.django_sink import DjangoEventSink
from poc.backend.services.django_camera_config import load_camera_snapshot_from_django
import anyio





from dotenv import load_dotenv
load_dotenv()


# -----------------------------
# MODEL PATHS
# -----------------------------
PROJECT_ROOT = Path(__file__).resolve().parents[2]
PPE_WEIGHTS = os.getenv("PPE_WEIGHTS", str(PROJECT_ROOT / "models" / "ppe.pt"))
FORKLIFT_WEIGHTS = os.getenv("FORKLIFT_WEIGHTS", str(PROJECT_ROOT / "models" / "forklift.pt"))
PALLET_WEIGHTS = os.getenv("PALLET_WEIGHTS", str(PROJECT_ROOT / "models" / "pallet.pt"))

UPLOADS_DIR = "uploads"
OUTPUTS_DIR = "outputs"
ensure_dirs(UPLOADS_DIR, OUTPUTS_DIR)

app = FastAPI(title="Safety PoC API")

# Camera sources and metadata are loaded from the Django control plane.

WAREHOUSE_ID = os.environ["WAREHOUSE_ID"]              # UUID from Django admin

sink = DjangoEventSink(
    warehouse_id=WAREHOUSE_ID,
    settings_module=os.environ.get("DJANGO_SETTINGS_MODULE", "control_plane.settings"),
)
sink.start()

EVENT_STORE = EventStore(cam_ids=list(range(1, 7)), sink=sink)


# -----------------------------
# Model cache (loaded once)
# -----------------------------
_MODELS: Dict[str, YOLO] = {}
_models_lock = threading.Lock()

def get_model(feature: str) -> Optional[YOLO]:
    weights = None
    if feature == "forklift":
        weights = FORKLIFT_WEIGHTS
    elif feature == "pallet":
        weights = PALLET_WEIGHTS
    elif feature in ("ppe", "walkway"):
        weights = PPE_WEIGHTS
    else:
        return None

    # Share one YOLO instance for ppe + walkway (same weights).
    cache_key = "ppe" if feature == "walkway" else feature

    with _models_lock:
        if cache_key in _MODELS:
            return _MODELS[cache_key]
        m = YOLO(weights)
        _MODELS[cache_key] = m
        return m


BASE_CFG = DEFAULT_RUNTIME_CONFIG.model_copy(deep=True)
BASE_CFG.device = "cuda" if os.environ.get("CUDA", "") else "cpu"


REGISTRY = CameraRegistry(
    event_store=EVENT_STORE,
    model_factory=get_model,
    runner_kwargs=dict(
        fps_out=20,
        infer_every_n=1,
        conf=0.55,
        target_w=960,
        jpeg_q=80,
    ),
)

# -----------------------------
# Camera runner threads (one per cam)
# -----------------------------
@app.on_event("startup")
async def start_camera_runners():
    snapshot = await anyio.to_thread.run_sync(
        load_camera_snapshot_from_django,
        os.environ.get("WAREHOUSE_ID"),
        os.environ.get("DJANGO_SETTINGS_MODULE", "control_plane.settings"),
    )
    REGISTRY.sync_from_snapshot(snapshot)


@app.on_event("shutdown")
def stop_camera_runners():
    REGISTRY.stop_all()
    try:
        if hasattr(sink, "stop"):
            sink.stop()
    except Exception:
        pass

# -----------------------------

def mjpeg_from_runner(cam_id: int, overlay: bool = True):
    boundary = b"--frame\r\nContent-Type: image/jpeg\r\n\r\n"
    while True:
        r = REGISTRY.get_runner(cam_id)
        if not r:
            time.sleep(0.2)
            continue

        r.set_overlay_enabled(overlay)
        jpg = r.get_latest_jpg()
        if jpg:
            yield boundary + jpg + b"\r\n"

        time.sleep(1 / 20.0)

@app.get("/api/cams")
def list_cams():
    cams = []
    snap = REGISTRY.snapshot or {}
    for cid, item in snap.items():
        meta = item.get("meta", {})
        cams.append({
            "id": cid,
            "name": meta.get("name", f"Cam {cid:02d}"),
            "area": meta.get("area", ""),
            "feature": meta.get("feature", "generic"),
            "stream": f"/api/cam/{cid}/mjpeg",
        })
    return JSONResponse({"cams": cams})

@app.get("/api/cam/{cam_id}/mjpeg")
def cam_stream(cam_id: int, overlay: int = Query(1)):
    return StreamingResponse(
        mjpeg_from_runner(cam_id, overlay=bool(overlay)),
        media_type="multipart/x-mixed-replace; boundary=frame"
    )

@app.post("/api/reload")
async def reload_from_db():
    snapshot = await anyio.to_thread.run_sync(
        lambda: load_camera_snapshot_from_django(
            warehouse_id=os.environ.get("WAREHOUSE_ID"),
            settings_module=os.environ.get("DJANGO_SETTINGS_MODULE", "control_plane.settings"),
        )
    )
    report = REGISTRY.sync_from_snapshot(snapshot)
    return {"ok": True, "report": report, "count": len(snapshot)}

@app.get("/api/cam/{cam_id}/stats")
def cam_stats(cam_id: int):
    s = EVENT_STORE.get_cam_stats(cam_id)
    if not s:
        s = {"alerts_today": 0, "events_processed": 0, "alarm": False, "last_event_ts": 0.0}
    return JSONResponse({"cam_id": cam_id, **s})

@app.get("/api/summary")
def summary():
    return JSONResponse(EVENT_STORE.summary())

@app.get("/api/events/recent")
def recent_events(cam_id: Optional[int] = None, limit: int = 20):
    evs = EVENT_STORE.recent_events(cam_id=cam_id, limit=limit)
    return JSONResponse({"events": evs})

@app.get("/api/cam/{cam_id}/health")
def cam_health(cam_id: int):
    return REGISTRY.health(cam_id)

@app.post("/api/cam/{cam_id}/restart")
def cam_restart(cam_id: int):
    snap = REGISTRY.snapshot or {}
    item = snap.get(cam_id)
    if not item:
        return {"ok": False, "cam_id": cam_id, "error": "cam_not_in_snapshot"}

    ok = REGISTRY.restart_one(
        cam_id,
        item["path"],
        item["meta"].get("feature", "generic"),
        item["meta"],
        item["config"],
    )
    return {"ok": ok, "cam_id": cam_id}



# -----------------------------
# CORS + static outputs
# -----------------------------
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # PoC
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/outputs", StaticFiles(directory=OUTPUTS_DIR), name="outputs")

# Serve frame snapshots written under repo /evidence (paths stored on Django incidents).
_REPO_ROOT = Path(__file__).resolve().parents[2]
_EVIDENCE_DIR = _REPO_ROOT / "evidence"
_EVIDENCE_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/evidence", StaticFiles(directory=str(_EVIDENCE_DIR)), name="evidence")

# -----------------------------
# Upload pipeline endpoints (keep for later if you want)
# -----------------------------
JOBS: Dict[str, Dict[str, Any]] = {}



def new_job(feature: str) -> str:
    jid = str(uuid.uuid4())
    JOBS[jid] = {"id": jid, "feature": feature, "status": "queued", "error": None, "result": None}
    return jid

def set_job(jid: str, **kwargs):
    JOBS[jid].update(kwargs)

def worker_forklift(jid: str, video_path: str, zone_norm: dict, params: dict):
    try:
        set_job(jid, status="running")
        out_dir = os.path.join(OUTPUTS_DIR, jid)
        ensure_dirs(out_dir)

        run_forklift_pipeline(
            video_path=video_path,
            out_dir=out_dir,
            weights_path=FORKLIFT_WEIGHTS,
            zone_norm=zone_norm,
            **params
        )

        set_job(jid, status="done", result={
            "annotated_video": f"/outputs/{jid}/annotated.mp4",
            "events_json": f"/outputs/{jid}/events.json",
        })
    except Exception as e:
        set_job(jid, status="error", error=str(e))

def worker_pallet(jid: str, video_path: str, zone_norm: dict, params: dict):
    try:
        set_job(jid, status="running")
        out_dir = os.path.join(OUTPUTS_DIR, jid)
        ensure_dirs(out_dir)

        run_pallet_pipeline(
            video_path=video_path,
            out_dir=out_dir,
            weights_path=PALLET_WEIGHTS,
            zone_norm=zone_norm,
            **params
        )

        set_job(jid, status="done", result={
            "annotated_video": f"/outputs/{jid}/annotated.mp4",
            "events_json": f"/outputs/{jid}/events.json",
        })
    except Exception as e:
        set_job(jid, status="error", error=str(e))

def worker_ppe(jid: str, video_path: str, entry_zone_norm: dict, required: dict, params: dict):
    try:
        set_job(jid, status="running")
        out_dir = os.path.join(OUTPUTS_DIR, jid)
        ensure_dirs(out_dir)

        run_ppe_pipeline(
            video_path=video_path,
            out_dir=out_dir,
            weights_path=PPE_WEIGHTS,
            entry_zone_norm=entry_zone_norm,
            required=required,
            **params
        )

        set_job(jid, status="done", result={
            "annotated_video": f"/outputs/{jid}/annotated.mp4",
            "events_json": f"/outputs/{jid}/events.json",
        })
    except Exception as e:
        set_job(jid, status="error", error=str(e))

@app.get("/api/health")
def health():
    return {"ok": True}

@app.get("/api/jobs/{job_id}")
def job_status(job_id: str):
    return JOBS.get(job_id, {"error": "not_found"})

@app.post("/api/analyze/forklift")
async def analyze_forklift(file: UploadFile = File(...)):
    jid = new_job("forklift")
    up_path = os.path.join(UPLOADS_DIR, f"{jid}_{file.filename}")
    with open(up_path, "wb") as f:
        shutil.copyfileobj(file.file, f)

    zone_norm = {"x1": 0.05, "y1": 0.10, "x2": 0.95, "y2": 0.95}
    params = dict(
        conf=0.3, iou=0.5, imgsz=640,
        device="cuda" if os.environ.get("CUDA", "") else "cpu",
        max_speed_px_s=250.0,
        min_dist_px_forklift_person=140.0,
        min_dist_px_forklift_forklift=160.0,
    )

    threading.Thread(target=worker_forklift, args=(jid, up_path, zone_norm, params), daemon=True).start()
    return {"job_id": jid}

@app.post("/api/analyze/pallet")
async def analyze_pallet(file: UploadFile = File(...)):
    jid = new_job("pallet")
    up_path = os.path.join(UPLOADS_DIR, f"{jid}_{file.filename}")
    with open(up_path, "wb") as f:
        shutil.copyfileobj(file.file, f)

    zone_norm = {"x1": 0.05, "y1": 0.10, "x2": 0.95, "y2": 0.95}
    params = dict(
        conf=0.8, iou=0.5, imgsz=640,
        device="cuda" if os.environ.get("CUDA", "") else "cpu",
        dwell_seconds=15 * 60,
        stationary_eps_px=8.0,
        poc_time_multiplier=60.0,
    )

    threading.Thread(target=worker_pallet, args=(jid, up_path, zone_norm, params), daemon=True).start()
    return {"job_id": jid}

@app.post("/api/analyze/ppe")
async def analyze_ppe(file: UploadFile = File(...)):
    jid = new_job("ppe")
    up_path = os.path.join(UPLOADS_DIR, f"{jid}_{file.filename}")
    with open(up_path, "wb") as f:
        shutil.copyfileobj(file.file, f)

    entry_zone_norm = {"x1": 0.20, "y1": 0.10, "x2": 0.80, "y2": 0.95}
    required = {"helmet": True, "vest": True, "shoes": True, "gloves": False, "mask": False}
    params = dict(
        conf=0.35, iou=0.5, imgsz=640,
        device="cuda" if os.environ.get("CUDA", "") else "cpu",
    )

    threading.Thread(target=worker_ppe, args=(jid, up_path, entry_zone_norm, required, params), daemon=True).start()
    return {"job_id": jid}
