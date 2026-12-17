import { ScrollView, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text } from "../../components/ui/text";
import { Button } from "../../components/ui/button";

export function ShopRegisteredSuccess({
  shopName,
  onViewShop,
}: {
  shopName: string;
  onViewShop: () => void;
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
          variant="display"
          role="heading"
          color="midnight"
          className="text-center"
        >
          Shop Registered!
        </Text>
        <Text className="text-center" accessibilityLiveRegion="polite">
          {shopName} is approved. Review and confirm its reference location
          separately.
        </Text>
        <Button className="w-full" onPress={onViewShop}>
          View shop
        </Button>
      </View>
    </ScrollView>
  );
}
