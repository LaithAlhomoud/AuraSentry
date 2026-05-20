import FeatureShell from "@/components/FeatureShell";
import UploadAndRun from "@/components/UploadAndRun";

export default function ForkliftPage() {
  return (
    <FeatureShell
      title="Forklift Safety"
      subtitle="Upload a video. Draw the safety zone. The backend detects forklifts + people and generates speed + proximity events."
    >
      <UploadAndRun feature="forklift" />
    </FeatureShell>
  );
}
