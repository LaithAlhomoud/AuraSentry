export type FeatureKey = "forklift" | "pallet" | "ppe";

export type ZoneNorm = { x1: number; y1: number; x2: number; y2: number };

export type JobStatus =
  | { status: "queued" | "running"; id: string; feature: FeatureKey; error?: string | null; result?: any }
  | { status: "done"; id: string; feature: FeatureKey; error?: string | null; result: { annotated_video: string; events_json: string } }
  | { status: "error"; id: string; feature: FeatureKey; error: string; result?: any };

export type EventsFile = {
  feature: FeatureKey;
  video?: string;
  zone_norm?: ZoneNorm;
  required?: Record<string, boolean>;
  params?: Record<string, any>;
  events: Array<Record<string, any>>;
};
