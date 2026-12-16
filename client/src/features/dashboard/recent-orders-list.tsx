import { FlatList, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text } from "../../components/ui/text";
import { LoadError } from "../../components/shared/LoadError";
import { useCursorPages } from "../../hooks/useCursorPages";
import { PageControls } from "../../components/shared/PageControls";
import { useOrders } from "../../hooks/queries/useOrders";
import { formatCurrency } from "../../lib/format";

export function RecentOrdersList() {
  const insets = useSafeAreaInsets();
  const pages = useCursorPages();
  const { data, isPending, error, refetch, isRefetching } = useOrders(
    pages.position,
  );

  return (
    <FlatList
      key={pages.cursor}
      className="flex-1 bg-canvas"
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 80 }}
      data={data?.orders}
      keyExtractor={(item) => item.id}
      refreshing={isRefetching}
      onRefresh={refetch}
      ListHeaderComponent={
        error && (
          <LoadError
            message={
              data
                ? "Couldn’t refresh the list. Showing saved orders."
                : error.message
            }
            onRetry={refetch}
          />
        )
      }
      ListEmptyComponent={
        isPending ? (
          <View accessibilityLabel="Loading orders" className="gap-2">
            <View className="h-20 bg-stone-border rounded-10" />
            <View className="h-20 bg-stone-border rounded-10" />
          </View>
        ) : data ? (
          <Text className="text-center">No orders yet.</Text>
        ) : null
      }
      renderItem={({ item }) => (
        <View className="flex-row flex-wrap items-center justify-between gap-3 p-4 bg-surface border-b border-stone-border">
          <View className="flex-1 min-w-36 gap-1">
            <Text variant="label-medium" color="midnight">
              {item.shopName}
            </Text>
            <Text variant="caption">
              {new Date(item.createdAt).toLocaleString()}
            </Text>
          </View>
          <View className="items-end gap-1">
            <Text variant="label-medium" color="midnight">
              {formatCurrency(item.totalAmount)}
            </Text>
            <Text variant="caption" className="capitalize">
              {item.cancelledAt
                ? "Cancelled"
                : item.fulfilmentStage.replace(/_/g, " ")}
            </Text>
          </View>
        </View>
      )}
      ListFooterComponent={
        (data || error) && (
          <View className="pt-4">
            <PageControls pagination={data?.pagination} pages={pages} />
          </View>
        )
      }
    />
  );
}
