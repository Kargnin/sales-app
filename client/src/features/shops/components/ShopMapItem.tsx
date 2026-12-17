import { View, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { Shop } from "@sales-app/shared";
import { Text } from "../../../components/ui/text";
import { shopStatusLabel } from "../ShopCard";

interface ShopMapItemProps {
  shop: Shop;
  isSelected?: boolean;
  onSelect: (shop: Shop) => void;
  onShopPress: (shop: Shop) => void;
}

export function ShopMapItem({
  shop,
  isSelected,
  onSelect,
  onShopPress,
}: ShopMapItemProps) {
  return (
    <View
      className={`flex-row items-center gap-2 px-3 py-2 mx-4 mb-2 rounded-10 border bg-surface ${isSelected ? "border-midnight" : "border-stone-border"}`}
    >
      <TouchableOpacity
        onPress={() => onSelect(shop)}
        accessibilityRole="button"
        accessibilityLabel={`Show ${shop.name} on map`}
        accessibilityState={{ selected: isSelected }}
        accessibilityHint={`${shopStatusLabel(shop)}, ${shop.primaryPhone}`}
        className="flex-1 min-h-[48px] justify-center"
      >
        <Text variant="label-medium" color="charcoal" numberOfLines={2}>
          {shop.name}
        </Text>
        {shop.addressLine && (
          <Text variant="caption" numberOfLines={1}>
            {shop.addressLine}
          </Text>
        )}
        <Text variant="caption">{shopStatusLabel(shop)}</Text>
      </TouchableOpacity>
      <TouchableOpacity
        onPress={() => onShopPress(shop)}
        className="w-[48px] h-[48px] rounded-full bg-surface-recessed items-center justify-center border border-stone-border"
        accessibilityLabel={`View details for ${shop.name}`}
        accessibilityRole="button"
      >
        <Ionicons name="chevron-forward" size={18} />
      </TouchableOpacity>
    </View>
  );
}
