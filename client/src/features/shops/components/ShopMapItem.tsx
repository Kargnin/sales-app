import { Pressable, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { ShopMapItem as MapShop } from "@sales-app/shared";
import { Text } from "../../../components/ui/text";
import { ShopStatusBadge, shopStatusLabel } from "../ShopCard";

interface PinProps {
  position: number;
  selected: boolean;
}

export function ShopNumber({ position, selected }: PinProps) {
  // The native map snapshots this view into a marker bitmap.
  const diameter = selected ? 40 : 32;
  return (
    <View
      style={{ width: diameter, height: diameter, borderRadius: diameter / 2 }}
      className={`items-center justify-center ${
        selected
          ? "bg-midnight border-2 border-ember-orange"
          : "bg-surface border border-charcoal"
      }`}
    >
      <Text
        variant="label-medium"
        color={selected ? "surface" : "midnight"}
        className="font-body-semibold tabular-nums"
        selectable={false}
        maxFontSizeMultiplier={1.2}
      >
        {position}
      </Text>
    </View>
  );
}

interface ShopMapItemProps extends PinProps {
  shop: MapShop;
  onShopPress: (id: string) => void;
}

export function ShopMapItem({
  shop,
  position,
  selected,
  onShopPress,
}: ShopMapItemProps) {
  return (
    <Pressable
      onPress={() => onShopPress(shop.id)}
      accessibilityRole="button"
      accessibilityLabel={`View details for ${shop.name}`}
      accessibilityState={{ selected }}
      accessibilityHint={[shop.addressLine, shopStatusLabel(shop)]
        .filter(Boolean)
        .join(", ")}
      className={`flex-1 flex-row items-center gap-3 rounded-10 border p-3 bg-surface active:bg-surface-recessed ${
        selected ? "border-midnight" : "border-stone-border"
      }`}
    >
      <ShopNumber position={position} selected={selected} />
      <View pointerEvents="none" className="flex-1 min-w-0 items-start gap-1">
        <Text
          variant="heading-sm"
          color="midnight"
          numberOfLines={1}
          selectable={false}
        >
          {shop.name}
        </Text>
        {shop.addressLine && (
          <Text numberOfLines={1} selectable={false}>
            {shop.addressLine}
          </Text>
        )}
        <ShopStatusBadge shop={shop} />
      </View>
      <Ionicons name="chevron-forward" size={20} accessible={false} />
    </Pressable>
  );
}
