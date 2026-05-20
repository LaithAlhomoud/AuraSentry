"use client";

import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { UploadCloud, Loader2, Sparkles } from "lucide-react";
import { FeatureKey, ZoneNorm, JobStatus } from "@/lib/types";
import { getJob, uploadVideo } from "@/lib/api";
import ZoneDraw from "./ZoneDraw";
import ResultsPanel from "./ResultsPanel";

type Props = {
  feature: FeatureKey;
  defaultZone?: ZoneNorm;
  extraControls?: React.ReactNode; // for PPE checklist etc.
};

export default function UploadAndRun({ feature, defaultZone, extraControls }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | undefined>(undefined);
  const [zone, setZone] = useState<ZoneNorm>(defaultZone ?? { x1: 0.2, y1: 0.15, x2: 0.8, y2: 0.9 });

  const [jobId, setJobId] = useState<string | null>(null);
  const [job, setJob] = useState<JobStatus | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // poll job
  useEffect(() => {
    if (!jobId) return;
    let alive = true;

    const tick = async () => {
      try {
        const j = await getJob(jobId);
        if (!alive) return;
        setJob(j);
        if (j.status === "done" || j.status === "error") {
          setBusy(false);
          return;
        }
      } catch (e) {
        setBusy(false);
      }
      if (alive) setTimeout(tick, 1000);
    };

    tick();
    return () => {
      alive = false;
    };
  }, [jobId]);

  const onPick = (f: File | null) => {
    setJobId(null);
    setJob(null);
    setFile(f);
  };

  const run = async () => {
    if (!file) return;
    setBusy(true);
    setJobId(null);
    setJob(null);

    // For PoC: backend currently uses default zones.
    // If you want zone & thresholds sent to backend, we’ll add JSON body endpoints next.
    const { job_id } = await uploadVideo(feature, file);
    setJobId(job_id);
  };

  const statusBadge = useMemo(() => {
    if (!job) return null;
    const base = "px-3 py-1 rounded-full text-xs border";
    if (job.status === "done") return <span className={`${base} bg-emerald-400/10 border-emerald-300/20 text-emerald-200`}>Done</span>;
    if (job.status === "error") return <span className={`${base} bg-red-400/10 border-red-300/20 text-red-200`}>Error</span>;
    if (job.status === "running") return <span className={`${base} bg-sky-400/10 border-sky-300/20 text-sky-200`}>Running</span>;
    return <span className={`${base} bg-white/5 border-white/10 text-white/70`}>Queued</span>;
  }, [job]);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="glass rounded-2xl p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-sm font-medium flex items-center gap-2">
                <Sparkles size={16} className="text-orange-300" />
                Upload
              </div>
              <div className="text-xs text-white/60">One video slot for this feature.</div>
            </div>
            {statusBadge}
          </div>

          <label className="mt-3 block rounded-2xl border border-dashed border-white/15 bg-white/5 hover:bg-white/10 transition cursor-pointer">
            <input
              type="file"
              accept="video/*"
              className="hidden"
              onChange={(e) => onPick(e.target.files?.[0] ?? null)}
            />
            <div className="p-6 flex flex-col items-center text-center gap-2">
              <UploadCloud className="text-white/70" />
              <div className="text-sm font-medium">
                {file ? file.name : "Drop a video or click to upload"}
              </div>
              <div className="text-xs text-white/60">
                MP4 recommended. PoC processes server-side.
              </div>
            </div>
          </label>

          <div className="mt-4 flex items-center gap-3">
            <button
              onClick={run}
              disabled={!file || busy}
              className="flex-1 rounded-2xl px-4 py-3 bg-orange-500/90 hover:bg-orange-500 disabled:opacity-50 disabled:cursor-not-allowed transition font-medium"
              type="button"
            >
              {busy ? (
                <span className="inline-flex items-center gap-2 justify-center">
                  <Loader2 className="animate-spin" size={16} />
                  Processing…
                </span>
              ) : (
                "Run analysis"
              )}
            </button>

            <button
              onClick={() => onPick(null)}
              className="rounded-2xl px-4 py-3 glass hover:bg-white/10 transition"
              type="button"
            >
              Reset
            </button>
          </div>

          {job?.status === "error" && (
            <div className="mt-3 rounded-xl border border-red-300/20 bg-red-500/10 p-3 text-sm text-red-200">
              {job.error || "Unknown error"}
            </div>
          )}

          {extraControls && (
            <div className="mt-4">
              {extraControls}
            </div>
          )}
        </div>

        <div className="lg:col-span-2">
          <ZoneDraw videoUrl={previewUrl} initialZone={zone} onZoneChange={setZone} />
        </div>
      </div>

      {job?.status === "done" && job.result?.annotated_video && job.result?.events_json && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45 }}
        >
          <ResultsPanel annotatedVideo={job.result.annotated_video} eventsJson={job.result.events_json} />
        </motion.div>
      )}
    </div>
  );
}
