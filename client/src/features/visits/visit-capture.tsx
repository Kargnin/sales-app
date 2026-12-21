import { View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { VisitEvidenceCapture } from "@sales-app/shared";
import { Card } from "../../components/ui/card";
import { Button } from "../../components/ui/button";
import { Text } from "../../components/ui/text";
import { useVisitCapture } from "./use-visit-capture";
import { VisitCamera } from "./visit-camera";
import { VisitPhotoFrame } from "./visit-photo-frame";

const messages = {
  permission: "Checking camera access…",
  location: "Checking location access…",
  first: "Getting GPS reading 1 of 2…",
  second: "Stay near the entrance for GPS reading 2 of 2…",
};

export function VisitCapture({
  shopId,
  disabled,
  onChange,
}: {
  shopId: string;
  disabled: boolean;
  onChange: (value: VisitEvidenceCapture | null) => void;
}) {
  const capture = useVisitCapture(shopId, onChange);
  const { state } = capture;
  const preview = capture.previewDraft?.previewSource();
  const showCamera = state.step === "camera";
  return (
    <Card className="gap-3">
      <View className="flex-row gap-2 items-center">
        <Ionicons name="camera-outline" size={22} accessible={false} />
        <Text
          variant="heading-sm"
          role="heading"
          color="charcoal"
          className="shrink"
        >
          Storefront verification
        </Text>
      </View>
      {preview ? (
        <VisitPhotoFrame
          source={preview}
          aspectRatio={preview.width / preview.height}
          label="Captured storefront photo"
          maxHeight={176}
        />
      ) : (
        capture.previewDraft && <Text>Photo preview unavailable</Text>
      )}
      {state.step === "idle" || showCamera ? (
        <>
          <Text>
            Take a live photo of the entrance. Stay here while we get two
            precise GPS readings.
          </Text>
          {state.step === "idle" && state.error && (
            <Text role="alert">{state.error}</Text>
          )}
          <Button
            variant="secondary"
            className="min-h-32 flex-col rounded-10 border-2 border-dashed border-ash bg-surface-recessed"
            accessibilityLabel="Open camera"
            disabled={disabled || showCamera}
            onPress={capture.openCamera}
          >
            <View className="size-12 rounded-pill bg-stone-border items-center justify-center">
              <Ionicons name="camera" size={24} accessible={false} />
            </View>
            <Text variant="label-medium" color="midnight" selectable={false}>
              Open camera
            </Text>
          </Button>
          {showCamera && (
            <VisitCamera
              step={state.status}
              disabled={disabled}
              onReady={capture.cameraReady}
              onUnavailable={capture.mountError}
              onTake={capture.takePhoto}
              onClose={capture.closeCamera}
            />
          )}
        </>
      ) : "evidence" in state ? (
        <>
          <Text
            variant="label-medium"
            color="midnight"
            accessibilityLiveRegion="polite"
          >
            {state.evidence.photo.source === "live_camera"
              ? "Photo uploaded"
              : state.step === "retry"
                ? "Photo upload unconfirmed"
                : "No photo"}{" "}
            · {state.evidence.readings.length} of 2 GPS readings
          </Text>
          {state.warnings.length > 0 && (
            <View className="gap-1">
              {state.warnings.map((warning) => (
                <Text key={warning} color="ember" role="alert">
                  {warning}
                </Text>
              ))}
              <Text>
                {state.step === "done"
                  ? "An Admin will need to review this visit after you finish."
                  : state.step === "retry"
                    ? "Retry this photo or continue without it. An Admin will review visits missing a photo."
                    : "Retake the evidence or continue for Admin review after you finish the visit."}
              </Text>
            </View>
          )}
          {state.step === "retry" && (
            <Button disabled={disabled} onPress={capture.retry}>
              Retry upload
            </Button>
          )}
          <Button
            disabled={disabled}
            variant="secondary"
            onPress={capture.retake}
          >
            Retake evidence
          </Button>
          {state.step !== "done" && (
            <Button
              disabled={disabled}
              variant="secondary"
              onPress={capture.continueForReview}
            >
              Continue for Admin review
            </Button>
          )}
        </>
      ) : (
        <>
          <Text role="status" accessibilityLiveRegion="polite">
            {state.step === "upload"
              ? `Uploading photo…${state.progress === undefined ? "" : ` ${state.progress}%`}`
              : messages[state.step]}
          </Text>
          <Button variant="secondary" onPress={capture.cancel}>
            Cancel capture
          </Button>
        </>
      )}
    </Card>
  );
}
