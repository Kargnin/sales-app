import { FlatList, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ReactElement } from "react";
import { isAvailableShop, type Shop } from "@sales-app/shared";
import { Text } from "../../components/ui/text";
import { Card } from "../../components/ui/card";
import { ShopCard } from "./ShopCard";

interface ShopGridViewProps {
  shops: Shop[];
  isLoading: boolean;
  isRefetching: boolean;
  onRefresh: () => void;
  onShopPress: (shop: Shop) => void;
  onReview: (shop: Shop) => void;
  onOrder: (shop: Shop) => void;
  footer: ReactElement | null;
}

export function ShopGridView({
  shops,
  isLoading,
  isRefetching,
  onRefresh,
  onShopPress,
  onReview,
  onOrder,
  footer,
}: ShopGridViewProps) {
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const columns = Math.min(
    4,
    Math.max(1, Math.floor((width - 20) / (170 * Math.max(1, fontScale)))),
  );
  return (
    <FlatList
      key={columns}
      numColumns={columns}
      data={shops}
      keyExtractor={(shop) => shop.id}
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="automatic"
      refreshing={isRefetching}
      onRefresh={onRefresh}
      contentContainerStyle={{
        paddingHorizontal: 10,
        paddingBottom: insets.bottom + 84,
      }}
      renderItem={({ item }) => (
        <View
          style={{ width: `${100 / columns}%`, paddingHorizontal: 6 }}
          className="pb-3"
        >
          <ShopCard
            shop={item}
            onPress={() => onShopPress(item)}
            onReview={() => onReview(item)}
            onOrder={isAvailableShop(item) ? () => onOrder(item) : undefined}
          />
        </View>
      )}
      ListEmptyComponent={
        isLoading ? (
          <View
            className="gap-3 p-2"
            accessible
            accessibilityLabel="Loading shops"
          >
            <View className="bg-stone-border rounded-10 h-48" />
            <View className="bg-stone-border rounded-10 h-48" />
          </View>
        ) : (
          <Card className="m-2 gap-2">
            <Text variant="heading-sm" color="charcoal">
              No shops found
            </Text>
            <Text>Try another name or filter, or register a shop.</Text>
          </Card>
        )
      }
      ListFooterComponent={footer}
    />
  );
}
