import { ScrollView, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Product } from "@sales-app/shared";
import { Text } from "../../components/ui/text";
import { Button } from "../../components/ui/button";
import { formatCurrency } from "../../lib/format";

export function ProductAddedSuccess({
  product,
  onView,
  onClose,
}: {
  product: Product;
  onView: () => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      className="flex-1 bg-canvas"
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{
        flexGrow: 1,
        justifyContent: "center",
        paddingTop: insets.top + 16,
        paddingBottom: insets.bottom + 84,
      }}
    >
      <View className="w-full max-w-md self-center items-center px-6 gap-4">
        <View className="w-20 h-20 rounded-full bg-success/15 items-center justify-center">
          <Ionicons name="checkmark" size={40} />
        </View>
        <Text
          role="heading"
          variant="display"
          color="midnight"
          className="text-center"
        >
          Product Added!
        </Text>
        <Text accessibilityLiveRegion="polite" className="text-center">
          {product.name} · {formatCurrency(product.sellingPrice)}
        </Text>
        <Button className="w-full" onPress={onView}>
          View product
        </Button>
        <Button variant="secondary" className="w-full" onPress={onClose}>
          Back to catalog
        </Button>
      </View>
    </ScrollView>
  );
}
