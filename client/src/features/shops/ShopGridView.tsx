import { FlatList, View } from "react-native";
import type { ReactElement } from "react";
import type { Shop } from "@sales-app/shared";
import { Text } from "../../components/ui/text";
import { Card } from "../../components/ui/card";
import { ShopCard, type ShopCardAction } from "./ShopCard";

interface ShopGridViewProps {
  shops: Shop[];
  columns: number;
  wide: boolean;
  isLoading: boolean;
  isRefetching: boolean;
  onRefresh: () => void;
  onShopPress: (shop: Shop) => void;
  actionFor: (shop: Shop) => ShopCardAction;
  footer: ReactElement | null;
}

export function ShopGridView({
  shops,
  isLoading,
  isRefetching,
  onRefresh,
  onShopPress,
  actionFor,
  columns: gridColumns,
  wide,
  footer,
}: ShopGridViewProps) {
  const columns = wide ? 1 : gridColumns;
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
        paddingBottom: 16,
      }}
      renderItem={({ item }) => (
        <View
          style={{ width: `${100 / columns}%`, paddingHorizontal: 6 }}
          className={wide ? "pb-1" : "pb-3"}
        >
          <ShopCard
            shop={item}
            wide={wide}
            onPress={() => onShopPress(item)}
            action={actionFor(item)}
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
