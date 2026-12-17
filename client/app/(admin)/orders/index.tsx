import { useState } from "react";
import { FlatList, View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Text } from "../../../src/components/ui/text";
import { Card } from "../../../src/components/ui/card";
import { Button } from "../../../src/components/ui/button";
import { AccessDenied } from "../../../src/components/layout/route-guard";
import { ListToolbar } from "../../../src/components/shared/FilterToolbar";
import { LoadError } from "../../../src/components/shared/LoadError";
import { PageControls } from "../../../src/components/shared/PageControls";
import { NewOrderButton } from "../../../src/features/orders/new-order-button";
import {
  OrderFilters,
  filterLabels,
  type OrderFilter,
} from "../../../src/features/orders/order-filters";
import { OrderRow } from "../../../src/features/orders/order-row";
import {
  useCursorPages,
  useListSearch,
} from "../../../src/hooks/useCursorPages";
import { useOrders } from "../../../src/hooks/queries/useOrders";
import { useOnline } from "../../../src/hooks/useOnline";
import { ApiError } from "../../../src/lib/apiClient";
import { useUIStore } from "../../../src/stores/uiStore";

export default function OrdersScreen() {
  // View all explicitly resets the list. Detail Back and ordinary tab changes
  // keep the current filters, search, scroll position and cursor.
  const version = useUIStore((state) => state.orderListVersion);
  return <OrdersList key={version} />;
}

function OrdersList() {
  const pages = useCursorPages();
  const { input, setInput, search } = useListSearch(pages.reset);
  const [status, setStatus] = useState<OrderFilter>();
  const online = useOnline();
  const { data, isPending, error, refetch, isFetching, isRefetching } =
    useOrders({
      ...pages.position,
      search,
      status,
    });
  const select = (next: OrderFilter) => {
    pages.reset();
    setStatus(next);
  };
  if (error instanceof ApiError && error.status === 403)
    return <AccessDenied />;
  const showResults =
    data && (data.orders.length > 0 || (online && !error && !isFetching));

  return (
    <View className="flex-1 bg-canvas">
      <View className="flex-1 w-full max-w-5xl self-center">
        <ListToolbar
          searchPlaceholder="Search by shop name"
          searchMaxLength={160}
          search={input}
          onSearchChange={setInput}
          active={!!status}
          filterLabel="Filter orders"
          filters={<OrderFilters status={status} onChange={select} />}
        />
        <FlatList
          key={JSON.stringify([search, status, pages.cursor])}
          keyboardShouldPersistTaps="handled"
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingBottom: 16,
          }}
          data={data?.orders}
          keyExtractor={(order) => order.id}
          refreshing={online && isRefetching}
          onRefresh={online ? refetch : undefined}
          ListHeaderComponent={
            <View className="gap-3 pb-3">
              <View className="flex-row flex-wrap items-center justify-between gap-2">
                <Text
                  variant="heading-sm"
                  color="charcoal"
                  className="flex-1 min-w-24"
                  accessibilityLiveRegion="polite"
                >
                  {showResults &&
                    `${data.pagination.totalCount} ${data.pagination.totalCount === 1 ? "order" : "orders"}`}
                </Text>
                <Button
                  variant="secondary"
                  accessibilityLabel="Refresh orders"
                  loading={online && isFetching}
                  disabled={!online}
                  onPress={() => void refetch()}
                  className="w-[48px] px-0 bg-transparent"
                >
                  {!(online && isFetching) && (
                    <Ionicons name="refresh-outline" size={22} />
                  )}
                </Button>
                <NewOrderButton />
              </View>
              <View className="flex-row flex-wrap gap-2">
                {status ? (
                  <Button
                    variant="secondary"
                    className="px-3"
                    onPress={() => select(undefined)}
                    accessibilityLabel={`Clear filter ${filterLabels[status]}`}
                  >
                    <Text variant="label-medium">{filterLabels[status]}</Text>
                    <Ionicons name="close" size={18} />
                  </Button>
                ) : (
                  (["order_review", "cancellation"] as const).map((queue) => (
                    <Button
                      key={queue}
                      variant="secondary"
                      className="px-2"
                      onPress={() => select(queue)}
                    >
                      {filterLabels[queue]}
                    </Button>
                  ))
                )}
              </View>
              {!online ? (
                <Text role="alert">
                  {data?.orders.length
                    ? "You’re offline. Showing saved orders."
                    : data
                      ? "You’re offline. Reconnect to refresh orders."
                      : "Reconnect to load orders."}
                </Text>
              ) : error ? (
                <LoadError
                  message={
                    data?.orders.length
                      ? "Couldn’t refresh. Showing saved orders."
                      : error.message
                  }
                  onRetry={refetch}
                  retrying={isFetching}
                />
              ) : null}
            </View>
          }
          ListEmptyComponent={
            isPending && online ? (
              <View
                accessible
                accessibilityLabel="Loading orders"
                className="gap-3"
              >
                <View className="h-24 bg-stone-border rounded-10" />
                <View className="h-24 bg-stone-border rounded-10" />
              </View>
            ) : showResults ? (
              <Card className="gap-2">
                <Text variant="heading-sm" color="charcoal">
                  {pages.cursor
                    ? "No more orders"
                    : search || status
                      ? "No matching orders"
                      : "No orders yet"}
                </Text>
                <Text>
                  {pages.cursor
                    ? "Go back to the previous page."
                    : search || status
                      ? "Try another shop name or change the filter."
                      : "Start with New Order to choose a shop and products."}
                </Text>
              </Card>
            ) : null
          }
          renderItem={({ item, index }) => (
            <OrderRow
              order={item}
              first={index === 0}
              last={index === (data?.orders.length ?? 0) - 1}
              onPress={() =>
                router.push({
                  pathname: "/(admin)/orders/[id]",
                  params: { id: item.id },
                })
              }
            />
          )}
          ListFooterComponent={
            data || error || !online ? (
              <View className="pt-4">
                <PageControls pagination={data?.pagination} pages={pages} />
              </View>
            ) : null
          }
        />
      </View>
    </View>
  );
}
