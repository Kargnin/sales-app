import { View, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { Shop } from "@sales-app/shared";
import { Text } from "../../components/ui/text";
import { Button } from "../../components/ui/button";

export const approvalLabels = {
  approved: "Approved",
  rejected: "Rejected",
  pending_approval: "Pending Approval",
};

export function shopStatusColor(shop: Shop) {
  if (shop.archivedAt) return "bg-stone-border";
  if (shop.approvalStatus === "pending_approval") return "bg-warning/20";
  return shop.approvalStatus === "approved"
    ? "bg-success/15"
    : "bg-mascot-peach";
}

export function shopStatusLabel(shop: Shop) {
  return (
    approvalLabels[shop.approvalStatus] + (shop.archivedAt ? " · Archived" : "")
  );
}

interface ShopCardProps {
  shop: Shop;
  onPress: () => void;
  onReview: () => void;
  onOrder?: () => void;
}

export function ShopCard({ shop, onPress, onReview, onOrder }: ShopCardProps) {
  const pending =
    shop.approvalStatus === "pending_approval" && !shop.archivedAt;
  const status = shopStatusLabel(shop);
  return (
    <View className="bg-surface border border-stone-border rounded-10 p-3 pt-9 mt-8 flex-1 gap-3 items-center">
      <View className="absolute -top-7 w-14 h-14 rounded-full bg-surface-recessed items-center justify-center border-2 border-surface">
        <Ionicons name="storefront" size={28} />
      </View>
      <TouchableOpacity
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`Shop ${shop.name}, ${status}, ${shop.primaryPhone}`}
        className="min-h-[48px] w-full gap-1 items-center flex-1"
      >
        <Text
          variant="caption"
          color="midnight"
          className={`rounded-pill px-2 py-1 text-center font-body-medium ${shopStatusColor(shop)}`}
        >
          {status}
        </Text>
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
          {shop.primaryPhone}
        </Text>
      </TouchableOpacity>
      <Button
        className="w-full px-1"
        accessibilityLabel={
          pending
            ? `Review ${shop.name}`
            : onOrder
              ? `New order for ${shop.name}`
              : `View details for ${shop.name}`
        }
        onPress={pending ? onReview : (onOrder ?? onPress)}
      >
        {pending ? "Review shop" : onOrder ? "New Order" : "View details"}
      </Button>
    </View>
  );
}
