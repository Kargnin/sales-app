import { View, TouchableOpacity, Linking } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { Shop } from "@sales-app/shared";
import { Text } from "../../components/ui/text";
import { Button } from "../../components/ui/button";

export const approvalLabels = {
  approved: "Approved",
  rejected: "Rejected",
  pending_approval: "Pending Approval",
};

interface ShopCardProps {
  shop: Shop;
  onPress: () => void;
  onReview: () => void;
}

export function ShopCard({ shop, onPress, onReview }: ShopCardProps) {
  return (
    <View className="bg-surface border border-stone-border rounded-xl p-3 pt-9 mt-8 flex-1 gap-3 items-center">
      <View className="absolute -top-7 w-14 h-14 rounded-full bg-surface-recessed items-center justify-center border-2 border-surface">
        <Ionicons name="storefront" size={28} color="#ff3e00" />
      </View>
      <TouchableOpacity
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`Shop ${shop.name}`}
        className="min-h-[48px] w-full gap-1 items-center flex-1"
      >
        <Text
          variant="heading-sm"
          color="charcoal"
          numberOfLines={2}
          className="text-center"
        >
          {shop.name}
        </Text>
        {shop.addressLine && (
          <Text variant="caption" numberOfLines={2} className="text-center">
            {shop.addressLine}
          </Text>
        )}
        <Text variant="caption" className="text-center">
          {approvalLabels[shop.approvalStatus]}
          {shop.archivedAt && " · Archived"}
        </Text>
      </TouchableOpacity>
      <Button
        variant="secondary"
        className="w-full px-1"
        accessibilityLabel={`Call ${shop.name}`}
        onPress={() => Linking.openURL(`tel:${shop.primaryPhone}`)}
      >
        {shop.primaryPhone}
      </Button>
      {shop.approvalStatus === "pending_approval" && !shop.archivedAt && (
        <Button
          className="w-full px-1"
          accessibilityLabel={`Review ${shop.name}`}
          onPress={onReview}
        >
          Review shop
        </Button>
      )}
    </View>
  );
}
