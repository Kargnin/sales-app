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
  wide: boolean;
  onPress: () => void;
  onReview: () => void;
  onOrder?: () => void;
}

export function ShopCard({
  shop,
  wide,
  onPress,
  onReview,
  onOrder,
}: ShopCardProps) {
  const pending =
    shop.approvalStatus === "pending_approval" && !shop.archivedAt;
  const status = shopStatusLabel(shop);
  const badge = (
    <View className={wide ? "w-[28%] items-start" : "items-center"}>
      <Text
        variant="caption"
        color="midnight"
        className={`rounded-pill px-2 py-1 text-center font-body-medium ${shopStatusColor(shop)}`}
      >
        {status}
      </Text>
    </View>
  );
  return (
    <View
      className={`bg-surface border border-stone-border rounded-10 flex-1 gap-3 items-center ${wide ? "flex-row pl-4 pr-2 py-2" : "p-3 pt-9 mt-8"}`}
    >
      {!wide && (
        <View className="absolute -top-7 w-14 h-14 rounded-full bg-surface-recessed items-center justify-center border-2 border-surface">
          <Ionicons name="storefront" size={28} />
        </View>
      )}
      <TouchableOpacity
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`Shop ${shop.name}, ${status}, ${shop.primaryPhone}`}
        className={`min-h-[48px] items-center flex-1 ${wide ? "flex-row gap-4" : "w-full gap-1"}`}
      >
        {!wide && badge}
        <View className={wide ? "flex-1 min-w-0" : "gap-1 items-center"}>
          <Text
            variant={wide ? "label-medium" : "heading-sm"}
            color="charcoal"
            numberOfLines={wide ? 2 : 3}
            className={wide ? "font-body-semibold" : "text-center"}
          >
            {shop.name}
          </Text>
          {shop.addressLine && (
            <Text
              variant="caption"
              numberOfLines={2}
              className={wide ? "" : "text-center"}
            >
              {shop.addressLine}
            </Text>
          )}
        </View>
        <Text variant={wide ? "body" : "caption"} className="tabular-nums">
          {shop.primaryPhone}
        </Text>
        {wide && badge}
      </TouchableOpacity>
      <Button
        variant={wide && !pending ? "secondary" : "primary"}
        className={wide ? "w-[20%] px-2 py-2" : "w-full px-1"}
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
