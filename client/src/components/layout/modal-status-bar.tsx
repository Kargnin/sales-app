import { View } from "react-native";
import { useThemeColor } from "../ui/use-theme-color";

// An Android dialog owns its status icons separately from the activity.
// The neutral inset keeps them legible over light, edge-to-edge sheets.
export function ModalStatusBar({ height }: { height: number }) {
  const backgroundColor = useThemeColor("ash");
  if (process.env.EXPO_OS !== "android") return null;
  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        height,
        backgroundColor,
      }}
    />
  );
}
