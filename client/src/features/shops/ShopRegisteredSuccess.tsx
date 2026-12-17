import { ScrollView, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { Shop } from "@sales-app/shared";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text } from "../../components/ui/text";
import { Button } from "../../components/ui/button";

export function ShopRegisteredSuccess({
  shop,
  submission,
  onViewShop,
}: {
  shop: Shop;
  submission: boolean;
  onViewShop: () => void;
}) {
  const insets = useSafeAreaInsets();
  const message = {
    pending_approval:
      "is pending approval. Check My Submissions or Notifications for updates.",
    approved: submission
      ? "is approved. It’s now in Available Shops."
      : "is approved. Review and confirm its reference location separately.",
    rejected:
      "was rejected. View the submission to review the reason and correct it.",
  };
  return (
    <ScrollView
      className="flex-1 bg-canvas"
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{
        flexGrow: 1,
        justifyContent: "center",
        paddingTop: insets.top + 16,
        paddingBottom: insets.bottom + 16,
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
          {submission ? "Shop submitted" : "Shop Registered!"}
        </Text>
        <Text className="text-center" accessibilityLiveRegion="polite">
          {shop.name} {message[shop.approvalStatus]}
        </Text>
        <Button className="w-full" onPress={onViewShop}>
          {submission ? "View submission" : "View shop"}
        </Button>
      </View>
    </ScrollView>
  );
}
