import {
  FlatList,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { useState, type ReactElement, type RefObject } from "react";
import type { Shop } from "@sales-app/shared";
import { Text } from "../../components/ui/text";
import { Card } from "../../components/ui/card";

interface ShopGridViewProps<T extends Shop> {
  shops: T[];
  columns: number;
  wide: boolean;
  isLoading: boolean;
  isRefetching: boolean;
  onRefresh: () => void;
  scrollOffset: RefObject<number | null>;
  renderShop: (shop: T) => ReactElement;
  header?: ReactElement | null;
  empty: { title: string; message: string } | null;
  footer: ReactElement | null;
}

export function ShopGridView<T extends Shop>({
  shops,
  isLoading,
  isRefetching,
  onRefresh,
  scrollOffset,
  renderShop,
  empty,
  columns: gridColumns,
  wide,
  header,
  footer,
}: ShopGridViewProps<T>) {
  const columns = wide ? 1 : gridColumns;
  const [initialOffset] = useState(() => ({
    x: 0,
    y: scrollOffset.current ?? 0,
  }));
  const rememberOffset = ({
    nativeEvent,
  }: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollOffset.current = Math.max(0, nativeEvent.contentOffset.y);
  };
  return (
    <FlatList
      key={columns}
      testID="shop-grid-view"
      numColumns={columns}
      contentOffset={initialOffset}
      onScrollEndDrag={rememberOffset}
      onMomentumScrollEnd={rememberOffset}
      data={shops}
      keyExtractor={(shop) => shop.id}
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="automatic"
      refreshing={isRefetching}
      onRefresh={onRefresh}
      ListHeaderComponent={header}
      contentContainerStyle={{
        paddingHorizontal: 10,
        paddingBottom: 16,
      }}
      renderItem={({ item }) => (
        <View
          style={{ width: `${100 / columns}%`, paddingHorizontal: 6 }}
          className={wide ? "pb-1" : "pb-3"}
        >
          {renderShop(item)}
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
        ) : empty ? (
          <Card className="m-2 gap-2">
            <Text variant="heading-sm" color="charcoal">
              {empty.title}
            </Text>
            <Text>{empty.message}</Text>
          </Card>
        ) : null
      }
      ListFooterComponent={footer}
    />
  );
}
