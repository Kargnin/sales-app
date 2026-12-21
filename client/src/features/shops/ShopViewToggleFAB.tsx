import { useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Button } from "../../components/ui/button";
import { Text } from "../../components/ui/text";
import { useThemeColor } from "../../components/ui/use-theme-color";

const icons = {
  Map: "map-outline",
  List: "list-outline",
  Grid: "grid-outline",
} as const;

export function ShopViewToggleFAB({
  destination,
  onToggle,
}: {
  destination: keyof typeof icons;
  onToggle: () => void;
}) {
  const { width, fontScale } = useWindowDimensions();
  const white = useThemeColor("surface");
  return (
    <Button
      onPress={onToggle}
      accessibilityLabel={`Switch to ${destination} view`}
      className="px-3 py-2 gap-1.5"
    >
      {width / fontScale >= 360 && (
        <Ionicons
          name={icons[destination]}
          size={18}
          color={white}
          accessible={false}
        />
      )}
      <Text variant="label-medium" color="surface" selectable={false}>
        {destination}
      </Text>
    </Button>
  );
}
