"use client";

import FeatureShell from "@/components/FeatureShell";
import UploadAndRun from "@/components/UploadAndRun";

function PPEControls() {
  // UI only for now (backend currently uses defaults).
  // Next step: send these to backend as JSON alongside the file.
  return (
    <div className="glass rounded-2xl p-4">
      <div className="text-sm font-medium">PPE Policy</div>
      <div className="text-xs text-white/60">UI toggles (wiring to backend is the next step).</div>

      <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
        {["helmet", "vest", "shoes", "gloves", "mask"].map((k) => (
          <label key={k} className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2">
            <input type="checkbox" defaultChecked={k === "helmet" || k === "vest" || k === "shoes"} />
            <span className="capitalize">{k}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

export default function PPEPage() {
  return (
    <FeatureShell
      title="PPE Gate Check"
      subtitle="Upload an entry video. Draw the entry zone. When people enter the zone, the system checks required PPE items."
    >
      <UploadAndRun feature="ppe" extraControls={<PPEControls />} />
    </FeatureShell>
  );
}
