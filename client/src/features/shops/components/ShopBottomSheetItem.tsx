import { View, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { Shop } from "@sales-app/shared";
import { Text } from "../../../components/ui/text";
import { approvalLabels } from "../ShopCard";

interface ShopBottomSheetItemProps {
  shop: Shop;
  isSelected?: boolean;
  onSelect: (shop: Shop) => void;
  onShopPress: (shop: Shop) => void;
}

export function ShopBottomSheetItem({
  shop,
  isSelected,
  onSelect,
  onShopPress,
}: ShopBottomSheetItemProps) {
  return (
    <View
      className={`flex-row items-center gap-2 p-4 mx-4 mb-3 rounded-xl border bg-surface ${isSelected ? "border-midnight" : "border-stone-border"}`}
    >
      <TouchableOpacity
        onPress={() => onSelect(shop)}
        accessibilityRole="button"
        accessibilityLabel={`Show ${shop.name} on map`}
        accessibilityState={{ selected: isSelected }}
        className="flex-1 gap-1"
      >
        <Text variant="heading-sm" color="charcoal" numberOfLines={2}>
          {shop.name}
        </Text>
        {shop.addressLine && <Text numberOfLines={2}>{shop.addressLine}</Text>}
        <Text variant="caption">
          {approvalLabels[shop.approvalStatus]}
          {shop.archivedAt && " · Archived"}
        </Text>
      </TouchableOpacity>
      <TouchableOpacity
        onPress={() => onShopPress(shop)}
        className="w-12 h-12 rounded-full bg-surface-recessed items-center justify-center border border-stone-border"
        accessibilityLabel={`View details for ${shop.name}`}
        accessibilityRole="button"
      >
        <Ionicons name="chevron-forward" size={18} color="#474645" />
      </TouchableOpacity>
    </View>
  );
}
