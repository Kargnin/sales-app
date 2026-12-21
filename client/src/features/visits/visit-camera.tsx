import { useEffect, useEffectEvent, useRef } from "react";
import { ActivityIndicator, Modal, Platform, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { CameraView } from "expo-camera";
import { Button } from "../../components/ui/button";
import { Text } from "../../components/ui/text";
import { useThemeColor } from "../../components/ui/use-theme-color";

// A 4:3 capture stream is shown upright in the portrait app.
const visitPhotoAspect = 3 / 4;

const guidance = {
  preview: "Starting camera…",
  ready: "Fit the entrance inside the frame.",
  taking: "Saving photo…",
};

export function VisitCamera({
  step,
  disabled,
  onReady,
  onUnavailable,
  onClose,
  onTake,
}: {
  step: keyof typeof guidance;
  disabled: boolean;
  onReady: () => void;
  onUnavailable: () => void;
  onClose: () => void;
  onTake: (camera: CameraView | null) => void;
}) {
  const camera = useRef<CameraView>(null);
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const white = useThemeColor("surface");
  const ink = useThemeColor("midnight");
  const busy = step !== "ready";

  // A busy Android camera can stay pending without reporting a mount error.
  const timedOut = useEffectEvent(onUnavailable);
  useEffect(() => {
    if (step !== "preview") return;
    const timer = setTimeout(timedOut, 15_000);
    return () => clearTimeout(timer);
  }, [step]);

  return (
    <Modal
      transparent
      animationType={reducedMotion ? "none" : "fade"}
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <View
        accessibilityViewIsModal
        onAccessibilityEscape={onClose}
        className="flex-1 items-center justify-center bg-midnight/75"
        style={{
          paddingTop: insets.top + 12,
          paddingBottom: insets.bottom + 12,
          paddingLeft: insets.left + 12,
          paddingRight: insets.right + 12,
        }}
      >
        <View className="w-full max-w-lg max-h-full overflow-hidden rounded-3xl bg-midnight">
          <View className="flex-row items-center justify-between gap-3 pl-5 pr-3 py-2">
            <Text
              variant="heading-sm"
              role="heading"
              color="surface"
              selectable={false}
              className="shrink"
            >
              Visit photo
            </Text>
            <Button
              className="h-[48px] w-[48px] bg-charcoal p-0"
              accessibilityLabel="Close camera"
              onPress={onClose}
            >
              <Ionicons
                name="close"
                size={26}
                color={white}
                accessible={false}
              />
            </Button>
          </View>
          {/* Only the space between the controls can shrink. Size the camera
              from its final height so a short screen also reduces its width. */}
          <View
            className="w-full shrink self-center items-center"
            style={{ aspectRatio: visitPhotoAspect }}
          >
            <CameraView
              ref={camera}
              accessibilityLabel="Live storefront camera"
              style={{ height: "100%", aspectRatio: visitPhotoAspect }}
              facing="back"
              mode="picture"
              ratio={Platform.OS === "android" ? "4:3" : undefined}
              pictureSize={Platform.OS === "ios" ? "Photo" : undefined}
              animateShutter={!reducedMotion}
              onCameraReady={onReady}
              onMountError={onUnavailable}
            />
          </View>
          <View className="items-center gap-4 px-4 pt-4 pb-6">
            <Text
              role="status"
              accessibilityLiveRegion="polite"
              variant="label-medium"
              color="surface"
              selectable={false}
              className="text-center"
            >
              {disabled && !busy
                ? "Waiting for visit availability…"
                : guidance[step]}
            </Text>
            <Button
              accessibilityLabel="Take photo"
              accessibilityState={{ disabled: disabled || busy, busy }}
              className="border-4 border-surface p-0 active:opacity-70"
              style={{ width: 80, height: 80 }}
              disabled={disabled || busy}
              onPress={() => onTake(camera.current)}
            >
              <View
                className="items-center justify-center rounded-pill bg-surface"
                style={{ width: 64, height: 64 }}
              >
                {busy && <ActivityIndicator color={ink} />}
              </View>
            </Button>
          </View>
        </View>
      </View>
    </Modal>
  );
}
