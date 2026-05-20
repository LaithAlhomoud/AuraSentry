# AURASentry

AI-powered warehouse safety and compliance monitoring prototype.

AURASentry turns existing warehouse camera feeds into live safety sensors. It combines YOLO-based computer vision, object tracking, rule-based safety logic, a Django control plane, a FastAPI inference engine, and a React/Three.js operator dashboard with alerts, incident workflow, analytics, report export, and a 3D digital twin.

## What It Detects

- PPE non-compliance.
- Forklift-person proximity risks.
- Forklift-forklift proximity risks.
- Forklift overspeed behavior.
- Pallet dwell or obstruction-like occupancy.
- Walkway and zone violations.

## System Architecture

```text
Django control plane
  -> camera, zone, rule, user, incident, analytics, and twin configuration
FastAPI AI engine
  -> camera runners, YOLO inference, ByteTrack tracking, rule evaluation, live events
React/Vite frontend
  -> CCTV grid, alert feed, digital twin, analytics dashboard, report export
```

Runtime event flow:

```text
Camera frame
  -> YOLO detection
  -> ByteTrack tracking
  -> safety rule evaluation
  -> EventStore cooldowns and live stats
  -> DjangoEventSink persistence
  -> Django Event database row
  -> dashboard, digital twin, email alerts, analytics, report export
```

## Main Directories

| Path | Purpose |
|---|---|
| `control_plane/` | Django control plane, database models, admin, API endpoints, incidents, analytics, supervisor contacts, email notifications. |
| `poc/backend/` | FastAPI AI engine, camera runners, YOLO model loading, tracking, rule evaluation, event store, persistence sink. |
| `VisualGUI/Desktop_GUI/smart-warehouse/` | React/Vite operator interface, CCTV grid, digital twin, alert feed, analytics dashboard, report export. |

## Technology Stack

- **AI / computer vision:** Python, Ultralytics YOLO, ByteTrack, OpenCV, PyTorch.
- **Backend runtime:** FastAPI, Pydantic-style runtime config, background persistence sink.
- **Control plane:** Django, Django ORM, PostgreSQL-compatible database configuration.
- **Frontend:** React, Vite, Zustand, Three.js, ECharts.
- **Alerts:** Django email notifications through SMTP.

## Local Setup

### 1. Django control plane

```powershell
cd control_plane
copy .env.example .env
python -m pip install -r ..\requirements.txt
python manage.py migrate
python manage.py runserver 8000
```

Update `control_plane/.env` with a real `DATABASE_URL`, `DJANGO_SECRET_KEY`, and `WAREHOUSE_ID`.

For local demos without SMTP delivery, set:

```text
EMAIL_BACKEND=django.core.mail.backends.console.EmailBackend
```

### 2. FastAPI AI engine

```powershell
cd poc\backend
copy .env.example .env
python -m pip install -r requirements.txt
cd ..\..
uvicorn poc.backend.main:app --reload --port 8001
```

Update `poc/backend/.env` with the same `WAREHOUSE_ID` and local model-weight paths.

### 3. React operator interface

```powershell
cd VisualGUI\Desktop_GUI\smart-warehouse
copy .env.example .env.local
npm install
npm run dev
```

The frontend runs on:

```text
http://127.0.0.1:5173
```

## Model Weights And Demo Media

Model weights and large demo videos are intentionally not committed to this repository.

Expected local weight paths can be configured in `poc/backend/.env`:

```text
PPE_WEIGHTS=models/ppe.pt
FORKLIFT_WEIGHTS=models/forklift.pt
PALLET_WEIGHTS=models/pallet.pt
```

If you train your own weights, place them outside git or in a locally ignored `models/` directory.

## Security Notes

- Do not commit `.env` files.
- Do not commit SMTP app passwords, database credentials, API keys, or private camera URLs.
- Do not commit generated evidence snapshots, uploaded videos, model weights, or build artifacts.
- The current repository is a proof-of-concept, not a production-hardened deployment.

## Project Status

AURASentry was developed as a senior design project proof of concept. It demonstrates the full workflow from camera input to AI inference, rule-based event generation, incident persistence, dashboard visualization, digital twin context, alerting, analytics, and report export.

Production deployment would require additional hardening, including site-specific validation, stronger observability, formal retention policies, security review, and deployment automation.
