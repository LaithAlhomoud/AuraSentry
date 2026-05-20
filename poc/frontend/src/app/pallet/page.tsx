import FeatureShell from "@/components/FeatureShell";
import UploadAndRun from "@/components/UploadAndRun";

export default function PalletPage() {
  return (
    <FeatureShell
      title="Pallet Dwell"
      subtitle="Upload a video. Draw the zone. The backend tracks pallets and triggers an alert if they remain stationary too long."
    >
      <UploadAndRun feature="pallet" />
    </FeatureShell>
  );
}
