import { Pressable } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useThemeColor } from "../../components/ui/use-theme-color";

interface ShopViewToggleFABProps {
  viewMode: "grid" | "map";
  list?: boolean;
  onToggle: () => void;
}

export function ShopViewToggleFAB({
  viewMode,
  list,
  onToggle,
}: ShopViewToggleFABProps) {
  const isGrid = viewMode === "grid";
  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="button"
      accessibilityLabel={
        isGrid
          ? "Switch to Map view"
          : list
            ? "Switch to List view"
            : "Switch to Grid view"
      }
      className="h-[48px] w-[48px] items-center justify-center rounded-pill bg-midnight active:opacity-80"
    >
      <Ionicons
        name={isGrid ? "map-outline" : list ? "list-outline" : "grid-outline"}
        size={22}
        color={useThemeColor("surface")}
      />
    </Pressable>
  );
}
