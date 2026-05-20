import { create } from "zustand";
import { worldXZFromNormMapCoords } from "../utils/twinMapCoords";

// Generate unique ID for alerts
const generateAlertId = () =>
  `alert-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

// -------- Demo data (kept) --------
const initialObjects = [
  {
    id: "FL-01",
    type: "Forklift",
    x: 5,
    y: 0,
    z: 3,
    status: "Safe",
    metadata: { speed: "4.2 km/h", operator: "John D." },
    trail: [],
  },
  {
    id: "FL-02",
    type: "Forklift",
    x: -8,
    y: 0,
    z: -5,
    status: "Warning",
    metadata: { speed: "7.8 km/h", operator: "Mike S." },
    trail: [],
  },
  {
    id: "FL-03",
    type: "Forklift",
    x: 12,
    y: 0,
    z: -2,
    status: "Violation",
    metadata: { speed: "12.5 km/h", operator: "Sarah K.", alert: "SPEED LIMIT EXCEEDED" },
    trail: [],
  },
  {
    id: "PAL-001",
    type: "Pallet",
    x: -3,
    y: 0,
    z: 6,
    status: "Safe",
    metadata: { contents: "Electronics", weight: "450kg" },
    trail: [],
  },
  {
    id: "PAL-002",
    type: "Pallet",
    x: 8,
    y: 0,
    z: 8,
    status: "Safe",
    metadata: { contents: "Machinery Parts", weight: "820kg" },
    trail: [],
  },
  {
    id: "PPE-01",
    type: "Personnel",
    x: -6,
    y: 0,
    z: 2,
    status: "Safe",
    metadata: { name: "Worker A", ppe: "Helmet ✓ Vest ✓" },
    trail: [],
  },
  {
    id: "PPE-02",
    type: "Personnel",
    x: 2,
    y: 0,
    z: -4,
    status: "Violation",
    metadata: { name: "Worker B", ppe: "NO HELMET", alert: "PPE VIOLATION" },
    trail: [],
  },
  {
    id: "PPE-03",
    type: "Personnel",
    x: 10,
    y: 0,
    z: 5,
    status: "Warning",
    metadata: { name: "Worker C", ppe: "Helmet ✓ No Vest" },
    trail: [],
  },
];

const initialAlerts = [
  {
    id: generateAlertId(),
    timestamp: new Date().toISOString(),
    type: "SYSTEM",
    message: "Surveillance system initialized",
    severity: "info",
  },
  {
    id: generateAlertId(),
    timestamp: new Date().toISOString(),
    type: "PPE",
    message: "PPE-02: Helmet not detected - Zone B",
    severity: "critical",
  },
  {
    id: generateAlertId(),
    timestamp: new Date().toISOString(),
    type: "SPEED",
    message: "FL-03: Speed limit exceeded (12.5 km/h)",
    severity: "critical",
  },
];

// -------- Backend helpers --------
const envApiBase =
  (typeof import.meta !== "undefined" && import.meta.env && (import.meta.env.VITE_API_BASE || import.meta.env.VITE_FASTAPI_URL)) ||
  "http://127.0.0.1:8001";

const rawViteDjango =
  typeof import.meta !== "undefined" && import.meta.env && import.meta.env.VITE_DJANGO_BASE;
const trimmedDjango =
  rawViteDjango !== undefined && rawViteDjango !== null ? String(rawViteDjango).trim() : "";
/** Dev default "" = same origin; Vite proxies /api to Django (see vite.config.js). Production: set VITE_DJANGO_BASE at build time if the SPA is on another host. */
const envDjangoBase =
  trimmedDjango !== ""
    ? trimmedDjango.replace(/\/$/, "")
    : import.meta.env.DEV
      ? ""
      : "http://127.0.0.1:8000";

function resolveTwinFloorImageUrl(rawUrl) {
  const raw = String(rawUrl || "").trim();
  if (!raw) return "";
  if (/^(https?:)?\/\//i.test(raw) || raw.startsWith("data:") || raw.startsWith("blob:")) {
    return raw;
  }
  // Relative/absolute path from Django, e.g. "/media/floor.png" or "media/floor.png".
  const base = (envDjangoBase || "").replace(/\/$/, "");
  if (raw.startsWith("/")) {
    return base ? `${base}${raw}` : raw;
  }
  return base ? `${base}/${raw}` : `/${raw}`;
}

function withSpaTokenIfNeeded(url, spaToken) {
  const u = String(url || "").trim();
  const tok = String(spaToken || "").trim();
  if (!u || !tok) return u;
  if (!u.includes("/api/twin/floor-image/")) return u;
  const hasQ = u.includes("?");
  const hasTok = /(?:\?|&)spa_token=/.test(u);
  if (hasTok) return u;
  return `${u}${hasQ ? "&" : "?"}spa_token=${encodeURIComponent(tok)}`;
}

function warehouseIdFromEnv() {
  return (
    (typeof import.meta !== "undefined" && import.meta.env && import.meta.env.VITE_WAREHOUSE_ID) || null
  );
}

function readCsrfCookie() {
  if (typeof document === "undefined") return "";
  const m = document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : "";
}

const SPA_TOKEN_KEY = "warehouse_spa_token";

function readStoredSpaToken() {
  if (typeof localStorage === "undefined") return "";
  try {
    return localStorage.getItem(SPA_TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

function writeStoredSpaToken(t) {
  if (typeof localStorage === "undefined") return;
  try {
    if (t) localStorage.setItem(SPA_TOKEN_KEY, t);
    else localStorage.removeItem(SPA_TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

/** Set only during loginDjango → initDjangoAuth so /me cannot wipe UI if session cookie lags (localhost vs 127.0.0.1). */
let authLoginHydrate = null;

/** Deny-by-default until /me or login fills in; avoids showing tabs when keys are missing. */
const defaultAuthCapabilities = {
  can_view_grid: false,
  can_view_twin: false,
  can_view_analytics: false,
  can_manage_incidents: false,
  can_manage_zones: false,
};

/** When auth is enforced, a capability must be explicitly true; when not enforced, everything allowed. */
export function authCapAllows(authEnforced, caps, key) {
  if (!authEnforced) return true;
  return caps?.[key] === true;
}

function severityToUi(sev) {
  const s = String(sev || "").toLowerCase();
  if (s === "critical" || s === "high") return "critical";
  if (s === "medium") return "warning";
  if (s === "low") return "info";
  return "info";
}

function eventToAlert(evt) {
  const typ = String(evt?.type || "").toLowerCase();

  // normalize time
  const tsIso =
    evt?.ts && typeof evt.ts === "number"
      ? new Date(evt.ts * 1000).toISOString()
      : new Date().toISOString();

  // Most important: show cam + area always
  const cam = evt?.cam || `Cam ${evt?.cam_id ?? ""}`;
  const area = evt?.area ? ` • ${evt.area}` : "";

  const withRaw = (row) => ({ ...row, raw: evt });

  // Map backend event types -> UI labels
  if (typ.includes("ppe_missing")) {
    const missing = Array.isArray(evt?.missing) ? evt.missing.join(", ") : "PPE";
    return withRaw({
      timestamp: tsIso,
      type: "PPE",
      severity: "critical",
      message: `${cam}${area}: PPE missing (${missing})`,
    });
  }

  if (typ === "pallet_dwell") {
    const dwell = evt?.dwell_s != null ? ` (${evt.dwell_s}s)` : "";
    return withRaw({
      timestamp: tsIso,
      type: "PALLET",
      severity: "warning",
      message: `${cam}${area}: Pallet dwell exceeded${dwell}`,
    });
  }

  if (typ === "forklift_overspeed") {
    return withRaw({
      timestamp: tsIso,
      type: "SPEED",
      severity: "critical",
      message: `${cam}${area}: Forklift overspeed`,
    });
  }

  if (typ === "forklift_person_proximity") {
    return withRaw({
      timestamp: tsIso,
      type: "PROXIMITY",
      severity: "critical",
      message: `${cam}${area}: Forklift too close to person`,
    });
  }

  if (typ === "forklift_forklift_proximity") {
    return withRaw({
      timestamp: tsIso,
      type: "PROXIMITY",
      severity: "warning",
      message: `${cam}${area}: Forklift-to-forklift proximity`,
    });
  }

  if (typ === "walkway_violation") {
    return withRaw({
      timestamp: tsIso,
      type: "WALKWAY",
      severity: "critical",
      message: `${cam}${area}: Person outside authorized walkway`,
    });
  }

  // fallback
  return withRaw({
    timestamp: tsIso,
    type: String(evt?.type || "EVENT").toUpperCase(),
    severity: severityToUi(evt?.severity),
    message: `${cam}${area}: ${String(evt?.type || "event")}`,
  });
}

function clamp(n, a, b) {
  return Math.max(a, Math.min(b, n));
}

/**
 * Simple heuristic:
 * - alerts_today represent “bad” things
 * - events_processed represent overall activity
 * Score drops as alert ratio increases.
 */
function complianceFromSummary(summary) {
  const alerts = Number(summary?.alerts_today ?? 0);
  const events = Number(summary?.events_processed ?? 0);

  // Avoid divide by zero; assume at least 1 event if we have alerts.
  const denom = Math.max(1, events);
  const ratio = alerts / denom; // 0..1+ (usually small)

  // Map ratio -> score. Tune later.
  // ratio 0.00 => 100
  // ratio 0.05 => 85
  // ratio 0.10 => 70
  // ratio 0.20 => 40
  const score = 100 - ratio * 300;
  return clamp(Math.round(score), 0, 100);
}

function statusCountsFromSummary(summary) {
  // We don’t have true warning/violation split in backend summary yet.
  // So we approximate:
  // - each alert counts as a violation
  // - if alarm_cams non-empty, treat that as 1 warning “bucket”
  const violations = Number(summary?.alerts_today ?? 0);
  const warnings = Array.isArray(summary?.alarm_cams) && summary.alarm_cams.length > 0 ? 1 : 0;
  const safe = Math.max(0, 6 - (violations + warnings)); // optional placeholder
  return { safe, warnings, violations };
}

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

function clamp01(v) {
  return Math.max(0, Math.min(1, Number(v)));
}

/**
 * Backend track id when present (ByteTrack). PPE merged events omit per-person id — see applyEventToTwin fallback.
 */
function extractBackendTrackId(evt) {
  const pid = evt?.person_id;
  if (pid != null && Number.isFinite(Number(pid)) && Number(pid) >= 0) {
    return Number(pid);
  }
  const pal = evt?.pallet_id;
  if (pal != null && Number.isFinite(Number(pal)) && Number(pal) >= 0) {
    return Number(pal);
  }
  return null;
}

function normalizeTwinAreaKey(s) {
  return String(s || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function fnv1a32(str) {
  let h = 2166136261;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function unitFromSeed(seedStr, salt) {
  return (fnv1a32(`${seedStr}\0${salt}`) % 1000000) / 1000000;
}

function randomPointInTwinBounds(bounds, seedStr) {
  const xMin = Number(bounds.x_min);
  const xMax = Number(bounds.x_max);
  const zMin = Number(bounds.z_min);
  const zMax = Number(bounds.z_max);
  if (!Number.isFinite(xMin) || !Number.isFinite(xMax) || xMax <= xMin) return null;
  if (!Number.isFinite(zMin) || !Number.isFinite(zMax) || zMax <= zMin) return null;
  const u1 = unitFromSeed(seedStr, "x");
  const u2 = unitFromSeed(seedStr, "z");
  return {
    x: xMin + u1 * (xMax - xMin),
    y: 0,
    z: zMin + u2 * (zMax - zMin),
  };
}

function resolveEventAreaName(evt, cams) {
  const direct = String(evt?.area ?? "").trim();
  if (direct) return direct;
  const camId = evt?.cam_id;
  if (camId == null || !Array.isArray(cams)) return "";
  const row = cams.find((c) => Number(c.external_cam_id) === Number(camId));
  return String(row?.area ?? "").trim();
}

function normalizeTwinBounds(b) {
  if (!b || typeof b !== "object") return null;
  const xMin = Number(b.x_min);
  const xMax = Number(b.x_max);
  const zMin = Number(b.z_min);
  const zMax = Number(b.z_max);
  if (!Number.isFinite(xMin) || !Number.isFinite(xMax) || xMax <= xMin) return null;
  if (!Number.isFinite(zMin) || !Number.isFinite(zMax) || zMax <= zMin) return null;
  return { x_min: xMin, x_max: xMax, z_min: zMin, z_max: zMax };
}

function boundsForAreaName(areas, areaName) {
  const key = normalizeTwinAreaKey(areaName);
  if (!key || !Array.isArray(areas)) return null;
  const row = areas.find((a) => normalizeTwinAreaKey(a.name) === key);
  return normalizeTwinBounds(row?.twin_bounds);
}

/** Substring match on area labels (e.g. "Forklift Zone" vs "forklift zone a"). */
function boundsForAreaNameLoose(areas, areaName) {
  const exact = boundsForAreaName(areas, areaName);
  if (exact) return exact;
  const key = normalizeTwinAreaKey(areaName);
  if (!key || key.length < 2 || !Array.isArray(areas)) return null;
  for (const a of areas) {
    const b = normalizeTwinBounds(a?.twin_bounds);
    if (!b) continue;
    const an = normalizeTwinAreaKey(a.name);
    if (!an || an.length < 2) continue;
    if (an.includes(key) || key.includes(an)) return b;
  }
  return null;
}

/**
 * Always prefer a drawn floor box when any exist: exact name, then fuzzy name, then sole box,
 * else a stable pick by camera so markers stay inside *some* saved rectangle (not hardcoded XZ).
 */
function resolveTwinBoundsForEvent(areas, evt, cams) {
  const withBounds = Array.isArray(areas) ? areas.filter((a) => normalizeTwinBounds(a?.twin_bounds)) : [];
  if (withBounds.length === 0) return null;
  const areaName = resolveEventAreaName(evt, cams);
  const loose = boundsForAreaNameLoose(areas, areaName);
  if (loose) return loose;
  if (withBounds.length === 1) return normalizeTwinBounds(withBounds[0].twin_bounds);
  const cam = evt?.cam_id ?? "0";
  const idx = fnv1a32(`twinbounds|${cam}|${normalizeTwinAreaKey(areaName) || "na"}`) % withBounds.length;
  return normalizeTwinBounds(withBounds[idx].twin_bounds);
}

function clampPositionToTwinBounds(pos, bounds) {
  if (!bounds || typeof bounds !== "object") return pos;
  const xMin = Number(bounds.x_min);
  const xMax = Number(bounds.x_max);
  const zMin = Number(bounds.z_min);
  const zMax = Number(bounds.z_max);
  if (!Number.isFinite(xMin) || !Number.isFinite(xMax) || xMax <= xMin) return pos;
  if (!Number.isFinite(zMin) || !Number.isFinite(zMax) || zMax <= zMin) return pos;
  return {
    x: Math.min(xMax, Math.max(xMin, pos.x)),
    y: pos.y,
    z: Math.min(zMax, Math.max(zMin, pos.z)),
  };
}

/** Random stable XZ inside a drawn twin floor rectangle (see resolveTwinBoundsForEvent). */
function twinPositionFromTwinLayout(type, evt, twinLayout) {
  const areas = twinLayout?.areas;
  const cams = twinLayout?.cams || [];
  const bounds = resolveTwinBoundsForEvent(areas, evt, cams);
  if (!bounds) return null;
  const areaName = resolveEventAreaName(evt, cams);
  const cam = evt?.cam_id ?? "x";
  const track = extractBackendTrackId(evt);
  const seed = `${type}|${cam}|${track ?? "na"}|${areaName}`;
  return randomPointInTwinBounds(bounds, seed);
}

function stableTwinEntityId(twinType, camId, trackId, index) {
  const cam = camId ?? "x";
  if (trackId != null && trackId >= 0) {
    const prefix =
      twinType === "Forklift" ? "FK" : twinType === "Personnel" ? "PER" : twinType === "Pallet" ? "PAL" : "OBJ";
    return `${prefix}-CAM${cam}-T${trackId}`;
  }
  let idPrefix = "OBJ";
  if (twinType === "Forklift") idPrefix = "FK";
  if (twinType === "Personnel") idPrefix = "PPE";
  if (twinType === "Pallet") idPrefix = "PAL";
  return `${idPrefix}-CAM${cam}-${index}`;
}

function statusFromEventType(type, severity) {
  const t = String(type || "").toLowerCase();
  const s = String(severity || "").toLowerCase();

  if (
    t.includes("overspeed") ||
    t.includes("ppe_missing") ||
    t.includes("person_proximity") ||
    t.includes("walkway") ||
    s === "critical" ||
    s === "high"
  ) {
    return "Violation";
  }

  if (
    t.includes("forklift_forklift_proximity") ||
    t.includes("pallet_dwell") ||
    s === "medium" ||
    s === "warning"
  ) {
    return "Warning";
  }

  return "Safe";
}

function normalizeTwinTypeFromEvent(type) {
  const t = String(type || "").toLowerCase();

  if (t.includes("forklift") || t.includes("speed") || t.includes("proximity")) {
    return "Forklift";
  }
  if (t.includes("ppe")) {
    return "Personnel";
  }
  if (t.includes("walkway")) {
    return "Personnel";
  }
  if (t.includes("pallet")) {
    return "Pallet";
  }
  return null;
}

function defaultTwinMetadata(type, evt) {
  const area = evt?.area || "Unknown Area";
  const camId = evt?.cam_id ?? null;
  const eventType = evt?.type || "event";
  const ts = typeof evt?.ts === "number" ? evt.ts : Date.now() / 1000;

  if (type === "Forklift") {
    return {
      speed: evt?.speed || "N/A",
      operator: `Cam ${camId ?? "?"}`,
      area,
      sourceCamId: camId,
      lastEventType: eventType,
      lastSeenTs: ts,
    };
  }

  if (type === "Personnel") {
    return {
      name: `Worker @ Cam ${camId ?? "?"}`,
      ppe: "Unknown",
      area,
      sourceCamId: camId,
      lastEventType: eventType,
      lastSeenTs: ts,
    };
  }

  if (type === "Pallet") {
    return {
      contents: "Unknown",
      weight: "N/A",
      area,
      sourceCamId: camId,
      lastEventType: eventType,
      lastSeenTs: ts,
    };
  }

  return {
    area,
    sourceCamId: camId,
    lastEventType: eventType,
    lastSeenTs: ts,
  };
}

function defaultTwinPosition(type, evt, twinLayout = null) {
  if (twinLayout) {
    const fromLayout = twinPositionFromTwinLayout(type, evt, twinLayout);
    if (fromLayout) return fromLayout;
  }

  const camId = Number(evt?.cam_id || 0);
  const area = String(evt?.area || "").toLowerCase();

  // simple anchor logic by camera + area
  if (type === "Forklift") {
    if (camId === 1) return { x: -8, y: 0, z: -4 };
    if (camId === 2) return { x: 8, y: 0, z: -3 };
    if (camId === 3) return { x: -5, y: 0, z: 5 };
    if (area.includes("dock")) return { x: -10, y: 0, z: 2 };
    return { x: 0, y: 0, z: 0 };
  }

  if (type === "Personnel") {
    if (camId === 4) return { x: 4, y: 0, z: 6 };
    if (camId === 5) return { x: -4, y: 0, z: 4 };
    if (area.includes("safety")) return { x: 2, y: 0, z: 3 };
    return { x: 1, y: 0, z: 1 };
  }

  if (type === "Pallet") {
    if (camId === 6) return { x: 6, y: 0, z: 8 };
    if (area.includes("storage")) return { x: -2, y: 0, z: 7 };
    return { x: 3, y: 0, z: 6 };
  }

  return { x: 0, y: 0, z: 0 };
}

/**
 * Map image foot (normalized in frame) to twin XZ: linear map across the matched floor zone,
 * or across full map_extent if no zone — same convention as 2D editor (top of image → larger Z).
 */
function twinPositionFromImageFoot(type, evt, twinLayout = null) {
  const foot = evt?.foot;
  const fw = Number(evt?.frame_w);
  const fh = Number(evt?.frame_h);
  if (
    type === "Personnel" &&
    Array.isArray(foot) &&
    foot.length >= 2 &&
    fw > 0 &&
    fh > 0
  ) {
    const u = clamp01(foot[0] / fw);
    const v = clamp01(foot[1] / fh);
    const b = resolveTwinBoundsForEvent(twinLayout?.areas || [], evt, twinLayout?.cams || []);
    let x;
    let z;
    if (b) {
      const xMin = Number(b.x_min);
      const xMax = Number(b.x_max);
      const zMin = Number(b.z_min);
      const zMax = Number(b.z_max);
      x = xMin + u * (xMax - xMin);
      z = zMin + (1 - v) * (zMax - zMin);
    } else {
      const w = worldXZFromNormMapCoords(u, v, twinLayout?.map_extent);
      x = w.x;
      z = w.z;
    }
    return { x, y: 0, z };
  }
  return defaultTwinPosition(type, evt, twinLayout);
}

function twinPositionForEvent(type, evt, twinLayout = null) {
  const t = String(evt?.type || "").toLowerCase();
  if (type === "Personnel" && t.includes("walkway")) {
    return twinPositionFromImageFoot(type, evt, twinLayout);
  }
  return defaultTwinPosition(type, evt, twinLayout);
}

function buildTwinEntityFromEvent(evt, index = 1, twinLayout = null) {
  const type = normalizeTwinTypeFromEvent(evt?.type);
  if (!type) return null;

  const pos = twinPositionForEvent(type, evt, twinLayout);
  const status = statusFromEventType(evt?.type, evt?.severity);
  const camId = evt?.cam_id ?? "x";
  const ts = typeof evt?.ts === "number" ? evt.ts : Date.now() / 1000;
  const trackId = extractBackendTrackId(evt);

  const metadata = defaultTwinMetadata(type, evt);
  if (trackId != null) {
    metadata.trackId = trackId;
    metadata.trackLabel = `${type === "Pallet" ? "Pallet" : "Person"} #${trackId}`;
  }

  if (type === "Forklift") {
    metadata.alert =
      evt?.type === "forklift_overspeed"
        ? "SPEED LIMIT EXCEEDED"
        : evt?.type === "forklift_person_proximity"
        ? "TOO CLOSE TO PERSON"
        : evt?.type === "forklift_forklift_proximity"
        ? "FORKLIFT PROXIMITY"
        : metadata.alert;
  }

  if (type === "Personnel" && String(evt?.type || "").includes("ppe_missing")) {
    const missing = Array.isArray(evt?.missing) ? evt.missing.join(", ") : "PPE";
    metadata.ppe = `Missing: ${missing}`;
    metadata.alert = "PPE VIOLATION";
  }

  if (type === "Personnel" && String(evt?.type || "").includes("walkway")) {
    metadata.alert = metadata.alert || "WALKWAY VIOLATION";
  }

  if (type === "Pallet" && evt?.type === "pallet_dwell") {
    metadata.alert = evt?.dwell_s ? `DWELL ${evt.dwell_s}s` : "PALLET DWELL";
  }

  return {
    id: stableTwinEntityId(type, camId, trackId, index),
    type,
    x: pos.x,
    y: pos.y,
    z: pos.z,
    status,
    metadata: {
      ...metadata,
      createdFromEvent: true,
      dynamic: true,
      lastSeenTs: ts,
    },
    trail: [{ x: pos.x, y: pos.y, z: pos.z, timestamp: Date.now() }],
  };
}

export const useWarehouseStore = create((set, get) => ({
  // --------------------
  // UI / View state
  // --------------------
  view: "about", // "about" | "twin" | "grid" | "analytics"
  setView: (view) => set({ view }),

  backendComplianceScore: null, // number | null
  backendStatusCounts: { safe: 0, warnings: 0, violations: 0 },

  updateBackendComplianceFromSummary: (summary) => {
    const score = complianceFromSummary(summary);
    const counts = statusCountsFromSummary(summary);
    set({ backendComplianceScore: score, backendStatusCounts: counts });
  },


  // --------------------
  // Demo state (kept)
  // --------------------
//  detectedObjects: initialObjects,
  detectedObjects: [],
  alerts: initialAlerts,
  complianceScore: 72,
  isSimulating: true,
  selectedObject: null,
  focusedTwinEvent: null,

  // --------------------
  // Backend state (NEW)
  // --------------------
  apiBase: envApiBase,
  fastapiConnected: false,
  seenEventKeys: new Set(),
  _poller: null,

  djangoBase: envDjangoBase,
  djangoConnected: false,
  analyticsDashboard: null,
  analyticsError: null,

  authEnforced: false,
  authUser: null,
  authCapabilities: { ...defaultAuthCapabilities },
  csrfToken: "",
  djangoAccessToken: readStoredSpaToken(),

  incidents: [],
  incidentsLoading: false,
  incidentsError: null,
  incidentStatusFilter: "new", // new | acknowledged | resolved | all

  cams: [], // from /api/cams
  twinFloorAreas: [], // from Django GET /api/twin/layout/ (name matches Camera.area)
  twinMapExtent: null,
  twinFloorImageUrl: "",
  twinFloorLayoutLoaded: false,
  summary: null, // from /api/summary
  recentEvents: [], // from /api/events/recent
  lastEventTs: 0, // numeric unix ts of newest event we've ingested (best-effort)

  setApiBase: (apiBase) => set({ apiBase }),
  setIncidentStatusFilter: (status) => set({ incidentStatusFilter: status }),

  djangoJsonFetch: async (path, options = {}) => {
    const base = (get().djangoBase || envDjangoBase).replace(/\/$/, "");
    const p = path.startsWith("/") ? path : `/${path}`;
    const method = (options.method || "GET").toUpperCase();
    const headers = { ...(options.headers || {}) };
    const bearer = (get().djangoAccessToken || "").trim() || readStoredSpaToken();
    if (bearer) headers.Authorization = `Bearer ${bearer}`;
    if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
      const t = get().csrfToken || readCsrfCookie();
      if (t) headers["X-CSRFToken"] = t;
      if (!headers["Content-Type"] && options.body && typeof options.body === "string") {
        headers["Content-Type"] = "application/json";
      }
    }
    return fetch(`${base}${p}`, {
      ...options,
      credentials: "include",
      headers,
    });
  },

  initDjangoAuth: async () => {
    const base = (get().djangoBase || envDjangoBase).replace(/\/$/, "");
    const wh = warehouseIdFromEnv();
    let serverRequiresLogin = false;
    try {
      // Discover server-side enforcement even if /me fails (CORS/session/warehouse mismatch).
      const stRes = await fetch(`${base}/api/auth/status/`, { credentials: "omit" });
      const st = await stRes.json().catch(() => ({}));
      serverRequiresLogin = st.auth_enforced === true;

      await get().djangoJsonFetch("/api/auth/csrf/", { method: "GET" });
      const token = readCsrfCookie();
      if (token) set({ csrfToken: token });

      const qs = wh ? `?warehouse_id=${encodeURIComponent(wh)}` : "";
      const res = await get().djangoJsonFetch(`/api/auth/me${qs}`, { method: "GET" });
      const data = await res.json().catch(() => ({}));

      if (res.ok && data.auth_enforced === true && data.authenticated === false) {
        const had = (get().djangoAccessToken || readStoredSpaToken()).trim();
        if (had) {
          writeStoredSpaToken("");
          set({ djangoAccessToken: "" });
        }
      }

      if (!res.ok) {
        const denied = res.status === 403 && data?.error === "warehouse_access_denied";
        set({
          authEnforced:
            serverRequiresLogin || Boolean(data.auth_enforced) || res.status === 401,
          authUser: denied && data.user ? data.user : null,
          authCapabilities: {
            ...defaultAuthCapabilities,
            ...(data.capabilities || {}),
          },
          djangoConnected: true,
        });
        return data;
      }

      const pending = authLoginHydrate;
      const serverAuthed = data.authenticated === true;
      let nextUser = null;
      let nextCaps = { ...defaultAuthCapabilities, ...(data.capabilities || {}) };
      if (serverAuthed && data.user) {
        nextUser = data.user;
      } else if (!serverAuthed && pending?.user) {
        nextUser = pending.user;
        nextCaps = { ...defaultAuthCapabilities, ...(pending.capabilities || {}) };
      } else {
        nextUser = data.user || null;
      }

      set({
        authEnforced: serverRequiresLogin || !!data.auth_enforced,
        authUser: nextUser,
        authCapabilities: nextCaps,
        csrfToken: readCsrfCookie() || get().csrfToken,
        djangoConnected: true,
      });
      return data;
    } catch (e) {
      set({
        djangoConnected: false,
        authEnforced: serverRequiresLogin,
      });
      return null;
    }
  },

  loginDjango: async (username, password) => {
    const wh = warehouseIdFromEnv();
    try {
      const res = await get().djangoJsonFetch("/api/auth/login/", {
        method: "POST",
        body: JSON.stringify({ username, password, warehouse_id: wh }),
      });
      const text = await res.text();
      let data = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        data = { _raw: text };
      }
      if (!res.ok) {
        const raw = String(data._raw || "").toLowerCase();
        const msg =
          data.detail ||
          data.error ||
          (res.status === 403 && raw.includes("csrf")
            ? "Login blocked (CSRF). Open the app and set VITE_DJANGO_BASE to the same hostname (localhost vs 127.0.0.1)."
            : null);
        return { ok: false, error: msg || `login ${res.status}` };
      }
      if (data.spa_token) {
        writeStoredSpaToken(data.spa_token);
        set({ djangoAccessToken: data.spa_token });
      }
      authLoginHydrate = data.user
        ? { user: data.user, capabilities: data.capabilities }
        : null;
      await get().initDjangoAuth();
      return { ok: true };
    } finally {
      authLoginHydrate = null;
    }
  },

  logoutDjango: async () => {
    await get().djangoJsonFetch("/api/auth/logout/", { method: "POST", body: "{}" });
    writeStoredSpaToken("");
    set({ djangoAccessToken: "" });
    await get().initDjangoAuth();
  },

  // --------------------
  // Existing actions (kept)
  // --------------------
  updateObjects: (objects) => set({ detectedObjects: objects }),

  updateObjectPosition: (id, position) =>
    set((state) => {
      const now = Date.now();
      return {
        detectedObjects: state.detectedObjects.map((obj) => {
          if (obj.id === id) {
            const trail = [...(obj.trail || []), { ...position, timestamp: now }]
              .filter((p) => now - p.timestamp < 10000)
              .slice(-100);
            return { ...obj, ...position, trail };
          }
          return obj;
        }),
      };
    }),

  updateObjectStatus: (id, status) =>
    set((state) => ({
      detectedObjects: state.detectedObjects.map((obj) => (obj.id === id ? { ...obj, status } : obj)),
    })),

  applyEventToTwin: (evt) =>
    set((state) => {
      const type = String(evt?.type || "").toLowerCase();
      const severity = String(evt?.severity || "").toLowerCase();
      const nextStatus = statusFromEventType(type, severity);
      const twinType = normalizeTwinTypeFromEvent(type);
      const now = Date.now();
      const evtTs = typeof evt?.ts === "number" ? evt.ts : now / 1000;
      const trackId = extractBackendTrackId(evt);
      const twinLayout = {
        areas: state.twinFloorAreas || [],
        cams: state.cams || [],
        map_extent: state.twinMapExtent,
      };

      if (!twinType) {
        return {};
      }

      // Match by backend track id when present (multiple people per camera get separate markers).
      let matched = false;
      let dynamicIndexCount = 0;

      const useFootPos =
        twinType === "Personnel" &&
        type.includes("walkway") &&
        Array.isArray(evt?.foot) &&
        evt.foot.length >= 2 &&
        Number(evt?.frame_w) > 0 &&
        Number(evt?.frame_h) > 0;

      const nextObjects = state.detectedObjects.map((obj) => {
        if (obj.type === twinType && obj?.metadata?.dynamic) {
          dynamicIndexCount += 1;
        }

        const sameType = obj.type === twinType;
        const sameCam =
          String(obj?.metadata?.sourceCamId ?? "") === String(evt?.cam_id ?? "");
        const isDynamic = !!obj?.metadata?.dynamic;

        let shouldUpdate = false;
        if (sameType && sameCam && isDynamic) {
          if (trackId != null && trackId >= 0) {
            shouldUpdate = obj?.metadata?.trackId === trackId;
          } else if (!matched) {
            shouldUpdate = true;
            matched = true;
          }
        }

        if (!shouldUpdate) {
          return obj;
        }

        if (trackId != null && trackId >= 0) {
          matched = true;
        }

        let nextX;
        let nextZ;
        if (useFootPos) {
          const p = twinPositionFromImageFoot(twinType, evt, twinLayout);
          nextX = p.x;
          nextZ = p.z;
        } else {
          nextX =
            twinType === "Forklift"
              ? obj.x + randomBetween(-0.15, 0.15)
              : twinType === "Personnel"
              ? obj.x + randomBetween(-0.08, 0.08)
              : obj.x;

          nextZ =
            twinType === "Forklift"
              ? obj.z + randomBetween(-0.15, 0.15)
              : twinType === "Personnel"
              ? obj.z + randomBetween(-0.08, 0.08)
              : obj.z;
        }

        const areaBounds = resolveTwinBoundsForEvent(
          state.twinFloorAreas || [],
          evt,
          state.cams || []
        );
        if (areaBounds) {
          const clamped = clampPositionToTwinBounds(
            { x: nextX, y: obj.y || 0, z: nextZ },
            areaBounds
          );
          nextX = clamped.x;
          nextZ = clamped.z;
        }

        const nextMetadata = {
          ...obj.metadata,
          sourceCamId: evt?.cam_id ?? obj?.metadata?.sourceCamId,
          area: evt?.area || obj?.metadata?.area,
          lastEventType: evt?.type || obj?.metadata?.lastEventType,
          lastSeenTs: evtTs,
        };

        if (trackId != null && trackId >= 0) {
          nextMetadata.trackId = trackId;
          nextMetadata.trackLabel = `${twinType === "Pallet" ? "Pallet" : "Person"} #${trackId}`;
        }

        if (twinType === "Forklift") {
          nextMetadata.alert =
            type === "forklift_overspeed"
              ? "SPEED LIMIT EXCEEDED"
              : type === "forklift_person_proximity"
              ? "TOO CLOSE TO PERSON"
              : type === "forklift_forklift_proximity"
              ? "FORKLIFT PROXIMITY"
              : obj.metadata?.alert;
        }

        if (twinType === "Personnel" && type.includes("ppe_missing")) {
          const missing = Array.isArray(evt?.missing) ? evt.missing.join(", ") : "PPE";
          nextMetadata.ppe = `Missing: ${missing}`;
          nextMetadata.alert = "PPE VIOLATION";
        }

        if (twinType === "Personnel" && type.includes("walkway")) {
          nextMetadata.alert = "WALKWAY VIOLATION";
        }

        if (twinType === "Pallet" && type.includes("pallet_dwell")) {
          nextMetadata.alert = evt?.dwell_s ? `DWELL ${evt.dwell_s}s` : "PALLET DWELL";
        }

        return {
          ...obj,
          status: nextStatus,
          x: nextX,
          z: nextZ,
          metadata: nextMetadata,
          trail:
            twinType === "Pallet"
              ? obj.trail || []
              : [
                  ...(obj.trail || []),
                  { x: nextX, y: obj.y || 0, z: nextZ, timestamp: now },
                ]
                  .filter((p) => now - p.timestamp < 10000)
                  .slice(-100),
        };
      });

      if (matched) {
        return { detectedObjects: nextObjects };
      }

      const newEntity = buildTwinEntityFromEvent(evt, dynamicIndexCount + 1, twinLayout);
      if (!newEntity) {
        return {};
      }

      return {
        detectedObjects: [...nextObjects, newEntity],
      };
    }),

  addAlert: (alert) =>
    set((state) => ({
      alerts: [{ id: generateAlertId(), timestamp: new Date().toISOString(), ...alert }, ...state.alerts].slice(0, 50),
    })),

  clearAlerts: () => set({ alerts: [] }),

  updateComplianceScore: () =>
    set((state) => {
      const objects = state.detectedObjects;
      const violations = objects.filter((o) => o.status === "Violation").length;
      const warnings = objects.filter((o) => o.status === "Warning").length;
      const score = Math.max(0, Math.min(100, 100 - violations * 15 - warnings * 5));
      return { complianceScore: Math.round(score) };
    }),

  setSelectedObject: (id) => set({ selectedObject: id }),

  focusTwinFromAlert: (alert) =>
    set((state) => {
      const type = String(alert?.raw?.event_type || alert?.type || "").toLowerCase();
      const camId =
        alert?.raw?.camera?.external_cam_id ??
        alert?.raw?.cam_id ??
        alert?.raw?.camera?.id ??
        alert?.cam_id ??
        null;

      let targetType = null;
      if (type.includes("forklift") || type.includes("speed") || type.includes("proximity")) {
        targetType = "Forklift";
      } else if (type.includes("ppe")) {
        targetType = "Personnel";
      } else if (type.includes("pallet")) {
        targetType = "Pallet";
      }

      let target = null;

      const rawPid =
        alert?.raw?.payload?.person_id ??
        alert?.raw?.person_id ??
        alert?.person_id;
      const rawPal =
        alert?.raw?.payload?.pallet_id ??
        alert?.raw?.pallet_id ??
        alert?.pallet_id;

      if (targetType) {
        const byTrack =
          rawPid != null && targetType === "Personnel"
            ? state.detectedObjects.find(
                (obj) =>
                  obj.type === "Personnel" &&
                  String(obj?.metadata?.sourceCamId ?? "") === String(camId ?? "") &&
                  obj?.metadata?.trackId === Number(rawPid)
              )
            : null;
        const byPallet =
          rawPal != null && rawPal >= 0 && targetType === "Pallet"
            ? state.detectedObjects.find(
                (obj) =>
                  obj.type === "Pallet" &&
                  String(obj?.metadata?.sourceCamId ?? "") === String(camId ?? "") &&
                  obj?.metadata?.trackId === Number(rawPal)
              )
            : null;

        target =
          byTrack ||
          byPallet ||
          state.detectedObjects.find(
            (obj) =>
              obj.type === targetType &&
              String(obj?.metadata?.sourceCamId ?? "") === String(camId ?? "")
          ) ||
          state.detectedObjects.find((obj) => obj.type === targetType) ||
          null;
      }

      return {
        selectedObject: target?.id || null,
        focusedTwinEvent: alert || null,
      };
    }),

  clearTwinFocus: () =>
    set({
      selectedObject: null,
      focusedTwinEvent: null,
    }),

  pruneStaleTwinEntities: ({ maxAgeMs = 60000 } = {}) =>
    set((state) => {
      const nowSec = Date.now() / 1000;

      return {
        detectedObjects: state.detectedObjects.filter((obj) => {
          const lastSeenTs = Number(obj?.metadata?.lastSeenTs || 0);

          // keep original demo objects unless they were dynamically created
          if (!obj?.metadata?.dynamic) return true;

          if (!lastSeenTs) return true;

          return nowSec - lastSeenTs <= maxAgeMs / 1000;
        }),
      };
    }),

  toggleSimulation: () => set((state) => ({ isSimulating: !state.isSimulating })),

  // Demo simulation (kept)
  simulateMovement: () => {
    const state = get();
    if (!state.isSimulating) return;

    state.detectedObjects.forEach((obj) => {
      if (obj.type === "Forklift" && !obj?.metadata?.dynamic) {
        const dx = (Math.random() - 0.5) * 0.3;
        const dz = (Math.random() - 0.5) * 0.3;
        const newX = Math.max(-15, Math.min(15, obj.x + dx));
        const newZ = Math.max(-10, Math.min(10, obj.z + dz));
        get().updateObjectPosition(obj.id, { x: newX, z: newZ });
      }
    });
  },

  // --------------------
  // Backend actions (NEW)
  // --------------------
  fetchCams: async () => {
    const { apiBase } = get();
    try {
      const res = await fetch(`${apiBase}/api/cams`);
      if (!res.ok) throw new Error(`cams ${res.status}`);
      const data = await res.json();
      set({ cams: data?.cams || [], fastapiConnected: true });
      return data?.cams || [];
    } catch (e) {
      set({ fastapiConnected: false });
      return [];
    }
  },

  fetchTwinFloorLayout: async () => {
    const wh = warehouseIdFromEnv();
    if (!wh) {
      set({ twinFloorLayoutLoaded: true });
      return null;
    }
    try {
      const res = await get().djangoJsonFetch(
        `/api/twin/layout/?warehouse_id=${encodeURIComponent(wh)}`,
        { method: "GET" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        set({ twinFloorLayoutLoaded: true, djangoConnected: res.status !== 401 });
        return null;
      }
      set({
        twinFloorAreas: Array.isArray(data.areas) ? data.areas : [],
        twinMapExtent: data.map_extent && typeof data.map_extent === "object" ? data.map_extent : null,
        twinFloorImageUrl: withSpaTokenIfNeeded(
          resolveTwinFloorImageUrl(data.floor_image_url),
          get().djangoAccessToken || readStoredSpaToken()
        ),
        twinFloorLayoutLoaded: true,
        djangoConnected: true,
      });
      return data;
    } catch {
      set({ twinFloorLayoutLoaded: true });
      return null;
    }
  },

  saveTwinFloorArea: async ({ name, map_shape, area_id }) => {
    const wh = warehouseIdFromEnv();
    if (!wh) return { ok: false, error: "missing_warehouse_id" };
    const n = String(name || "").trim();
    if (!n) return { ok: false, error: "name_required" };
    if (!map_shape || typeof map_shape !== "object") return { ok: false, error: "map_shape_required" };
    try {
      const body = { warehouse_id: wh, name: n, map_shape };
      if (area_id) body.area_id = String(area_id);
      const res = await get().djangoJsonFetch("/api/twin/areas/save/", {
        method: "POST",
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          ok: false,
          error: data.detail || data.error || `save ${res.status}`,
        };
      }
      await get().fetchTwinFloorLayout();
      return { ok: true, area: data.area };
    } catch (e) {
      return { ok: false, error: String(e?.message || e || "save failed") };
    }
  },

  deleteTwinFloorArea: async (areaId) => {
    if (!areaId) return { ok: false, error: "area_id_required" };
    try {
      const res = await get().djangoJsonFetch(`/api/twin/areas/${areaId}/delete/`, {
        method: "POST",
        body: "{}",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { ok: false, error: data.detail || data.error || `delete ${res.status}` };
      }
      await get().fetchTwinFloorLayout();
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String(e?.message || e || "delete failed") };
    }
  },

  fetchIncidents: async ({ status, cam_id = "all", limit = 50, silent = false } = {}) => {
    const { incidentStatusFilter, djangoJsonFetch } = get();

    const qs = new URLSearchParams();

    const finalStatus = status ?? incidentStatusFilter;
    if (finalStatus && finalStatus !== "all") qs.set("status", finalStatus);
    if (cam_id != null) qs.set("cam_id", String(cam_id));
    if (limit != null) qs.set("limit", String(limit));

    const wh = warehouseIdFromEnv();
    if (wh) qs.set("warehouse_id", wh);

    if (!silent) {
      set({ incidentsLoading: true, incidentsError: null });
    }

    try {
      const res = await djangoJsonFetch(`/api/incidents/?${qs.toString()}`, { method: "GET" });
      if (!res.ok) {
        const txt = await res.text().catch(() => "");
        throw new Error(`incidents ${res.status} ${txt}`.trim());
      }

      const data = await res.json();
      set({
        incidents: data?.incidents || [],
        incidentsLoading: false,
        incidentsError: null,
        djangoConnected: true,
      });
      return data?.incidents || [];
    } catch (e) {
      set({
        incidentsLoading: false,
        incidentsError: String(e?.message || e || "Failed to fetch incidents"),
        ...(silent ? {} : { djangoConnected: false }),
      });
      return [];
    }
  },

  resolveIncident: async (eventId, { notes = "" } = {}) => {
    const { djangoJsonFetch } = get();

    try {
      const res = await djangoJsonFetch(`/api/incidents/${eventId}/resolve/`, {
        method: "POST",
        body: JSON.stringify({ notes }),
      });

      if (!res.ok) {
        const txt = await res.text().catch(() => "");
        let detail = txt;
        try {
          const j = JSON.parse(txt);
          detail = j.detail || j.error || txt;
        } catch {
          /* raw text */
        }
        throw new Error(`resolve ${res.status}: ${detail}`.trim());
      }

      const data = await res.json().catch(() => ({}));
      const updated = data?.incident;

      set({ djangoConnected: true });
      await get().fetchIncidents({
        status: get().incidentStatusFilter,
        limit: 50,
        silent: true,
      });

      return updated || null;
    } catch (e) {
      set({
        incidentsError: String(e?.message || e || "Failed to resolve incident"),
      });
      return null;
    }
  },

  acknowledgeIncident: async (eventId) => {
    const { djangoJsonFetch } = get();

    try {
      const res = await djangoJsonFetch(`/api/incidents/${eventId}/acknowledge/`, {
        method: "POST",
        body: JSON.stringify({}),
      });

      if (!res.ok) {
        const txt = await res.text().catch(() => "");
        let detail = txt;
        try {
          const j = JSON.parse(txt);
          detail = j.detail || j.error || txt;
        } catch {
          /* raw text */
        }
        throw new Error(`acknowledge ${res.status}: ${detail}`.trim());
      }

      const data = await res.json().catch(() => ({}));
      const updated = data?.incident;

      set({ djangoConnected: true });
      await get().fetchIncidents({
        status: get().incidentStatusFilter,
        limit: 50,
        silent: true,
      });

      return updated || null;
    } catch (e) {
      set({
        incidentsError: String(e?.message || e || "Failed to acknowledge incident"),
      });
      return null;
    }
  },

    refreshIncidentWorkflow: async () => {
      const s = get();
      await s.fetchIncidents({ status: s.incidentStatusFilter, limit: 50 });
    },

    fetchAnalyticsDashboard: async ({ range = "15m", cam_id = "all", bucket } = {}) => {
    const { djangoJsonFetch } = get();

    const qs = new URLSearchParams();
    qs.set("range", range);
    qs.set("cam_id", cam_id);
    if (bucket) qs.set("bucket", bucket);

    const wh = warehouseIdFromEnv();
    if (wh) qs.set("warehouse_id", wh);

    try {
      const res = await djangoJsonFetch(`/api/analytics/dashboard/?${qs.toString()}`, { method: "GET" });
      if (!res.ok) {
        const txt = await res.text().catch(() => "");
        throw new Error(`dashboard ${res.status} ${txt}`.trim());
      }
      const data = await res.json();
      set({
        analyticsDashboard: data,
        djangoConnected: true,
        analyticsError: null,
      });
      return data;
    } catch (e) {
      set({
        djangoConnected: false,
        analyticsError: String(e?.message || e || "Failed to fetch"),
      });
      return null;
    }
  },

  fetchAnalyticsEvents: async ({ limit = 300 } = {}) => {
    const s = get();
    const evs = await s.fetchRecentEvents({ limit });
    // keep copy in state too (optional)
    set({ recentEvents: evs });
    return evs;
  },

  fetchSummary: async () => {
    const { apiBase, updateBackendComplianceFromSummary } = get();
    try {
        const res = await fetch(`${apiBase}/api/summary`);
        if (!res.ok) throw new Error(`summary ${res.status}`);
        const data = await res.json();
        set({ summary: data, fastapiConnected: true });
        updateBackendComplianceFromSummary(data);
        return data;
    } catch (e) {
      set({ fastapiConnected: false });
      return null;
    }
  },


  fetchRecentEvents: async ({ limit = 30, cam_id = undefined } = {}) => {
    const { apiBase } = get();
    const qs = new URLSearchParams();
    qs.set("limit", String(limit));
    if (cam_id != null) qs.set("cam_id", String(cam_id));

    try {
      const res = await fetch(`${apiBase}/api/events/recent?${qs.toString()}`);
      if (!res.ok) throw new Error(`events ${res.status}`);
      const data = await res.json();
      const evs = data?.events || [];
      set({ recentEvents: evs, fastapiConnected: true });
      return evs;
    } catch (e) {
      set({ fastapiConnected: false });
      return [];
    }
  },

  /**
   * Convert backend events -> HUD alerts, avoid re-adding old ones.
   * Best-effort dedupe uses latest ts we've seen.
   */
    ingestBackendEvents: (events) => {
    if (!Array.isArray(events) || events.length === 0) return;

    const state = get();
    const seen = state.seenEventKeys || new Set();

    // create a stable fingerprint for each event
    const keyOf = (e) => {
      const cam = e?.cam_id ?? "x";
      const typ = e?.type ?? "event";
      const ts = typeof e?.ts === "number" ? e.ts : 0;
      const pid = e?.person_id != null ? `p:${e.person_id}` : "";
      const pal = e?.pallet_id != null && e.pallet_id >= 0 ? `l:${e.pallet_id}` : "";
      // include count/missing sometimes for better uniqueness
      const extra =
        e?.missing ? `m:${(Array.isArray(e.missing) ? e.missing.join(",") : String(e.missing))}` :
        e?.count != null ? `c:${e.count}` :
        "";
      return `${cam}|${typ}|${ts}|${pid}|${pal}|${extra}`;
    };

    const fresh = [];
    let newestTs = Number(state.lastEventTs || 0);

    for (const e of events) {
      const k = keyOf(e);
      if (seen.has(k)) continue;
      seen.add(k);
      fresh.push(e);

      if (typeof e?.ts === "number") newestTs = Math.max(newestTs, e.ts);
    }

    if (fresh.length === 0) {
      // still save set ref
      set({ seenEventKeys: seen });
      return;
    }

    for (const evt of fresh) {
      get().applyEventToTwin(evt);
    }

    get().pruneStaleTwinEntities({ maxAgeMs: 90000 });

    const newAlerts = fresh
      .slice()
      .sort((a, b) => (b?.ts || 0) - (a?.ts || 0))
      .map((evt) => eventToAlert(evt))
      .map((a) => ({ id: generateAlertId(), ...a }));

    set((s) => ({
      lastEventTs: newestTs,
      seenEventKeys: seen,
      alerts: [...newAlerts, ...s.alerts].slice(0, 50),
    }));
  },
    bootstrapBackend: async () => {
    const s = get();
    await s.fetchCams();
    await s.fetchTwinFloorLayout();
    await s.fetchSummary();
    const evs = await s.fetchRecentEvents({ limit: 30 });
    s.ingestBackendEvents(evs);
  },

  startEventPolling: ({ intervalMs = 1000, limit = 25 } = {}) => {
    const state = get();
    if (state._poller) return; // already running

    const tick = async () => {
      const s = get();
      const evs = await s.fetchRecentEvents({ limit });
      s.ingestBackendEvents(evs);
    };

    // run once immediately
    tick();

    const id = setInterval(tick, intervalMs);
    set({ _poller: id });
  },

  stopEventPolling: () => {
    const id = get()._poller;
    if (id) clearInterval(id);
    set({ _poller: null });
  },
}));

// Expose store for debugging
if (typeof window !== "undefined") {
  window.__STORE__ = useWarehouseStore;
}

export default useWarehouseStore;
