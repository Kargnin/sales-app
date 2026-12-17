import { useEffect, useState } from "react";
import { View } from "react-native";
import { Image, type ImageSource } from "expo-image";
import { useIsFocused } from "expo-router";
import { Button } from "../../components/ui/button";
import { Text } from "../../components/ui/text";
import { ApiError, requestVisitPhoto } from "../../lib/http";
import { useAuthStore, withSession } from "../../stores/authStore";

type PhotoProps = {
  id: string;
  online: boolean;
  onImageError: () => void;
};

export function VisitPhoto(props: PhotoProps) {
  const focused = useIsFocused();
  const user = useAuthStore((state) => state.user);
  return focused && user ? (
    <PhotoPreview key={`${user.tenantId}:${user.id}:${props.id}`} {...props} />
  ) : null;
}

function PhotoPreview({ id, online, onImageError }: PhotoProps) {
  const [state, setState] = useState<"hidden" | "loading" | "ready" | "failed">(
    "hidden",
  );
  const [source, setSource] = useState<ImageSource>();
  const visible = state === "loading" || state === "ready";

  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    const { signal } = controller;
    let objectUrl: string | undefined;
    void withSession((userId) => requestVisitPhoto(id, userId, signal))
      .then((result) => {
        if (signal.aborted) return;
        if ("uri" in result) {
          setSource(result);
        } else {
          objectUrl = URL.createObjectURL(result);
          setSource({ uri: objectUrl });
        }
      })
      .catch((error) => {
        if (signal.aborted) return;
        setState("failed");
        if (error instanceof ApiError && [403, 404].includes(error.status))
          onImageError();
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id, visible, onImageError]);

  return (
    <>
      {state === "loading" && (
        <Text role="status" accessibilityLiveRegion="polite">
          Loading photo…
        </Text>
      )}
      {visible && source && (
        <View className="w-full h-80 overflow-hidden rounded-10 bg-surface-recessed">
          <Image
            style={{ flex: 1 }}
            accessible
            accessibilityLabel="Live camera evidence"
            source={source}
            cachePolicy="none"
            contentFit="contain"
            onLoad={() => setState("ready")}
            onError={() => {
              setSource(undefined);
              setState("failed");
              // Expo Image omits the HTTP status. Recheck the Visit through
              // the session-aware API to handle expiry or lost access.
              onImageError();
            }}
          />
        </View>
      )}
      {state === "failed" && (
        <Text role="alert">
          Couldn’t load the photo. Refresh the visit or try again.
        </Text>
      )}
      <Button
        variant="secondary"
        disabled={!visible && !online}
        onPress={() => {
          setSource(undefined);
          setState(visible ? "hidden" : "loading");
        }}
      >
        {state === "ready"
          ? "Hide photo"
          : state === "loading"
            ? "Cancel photo download"
            : state === "failed"
              ? "Retry photo"
              : "View photo"}
      </Button>
    </>
  );
}
