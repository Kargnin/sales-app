import { Image, type ImageSource } from "expo-image";
import type { ImageRef } from "expo-image-manipulator";

export function VisitPhotoFrame({
  source,
  aspectRatio,
  label,
  maxHeight,
  onLoad,
  onError,
}: {
  source: ImageSource | ImageRef;
  aspectRatio: number;
  label: string;
  maxHeight: number;
  onLoad?: () => void;
  onError?: () => void;
}) {
  return (
    <Image
      accessible
      accessibilityLabel={label}
      source={source}
      cachePolicy="none"
      contentFit="contain"
      style={{
        alignSelf: "center",
        width: "100%",
        maxHeight,
        maxWidth: maxHeight * aspectRatio,
        aspectRatio,
      }}
      onLoad={onLoad}
      onError={onError}
    />
  );
}
