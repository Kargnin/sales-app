import { useState } from "react";
import { FlatList, View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Text } from "../../components/ui/text";
import { Card } from "../../components/ui/card";
import { Button } from "../../components/ui/button";
import { AccessDenied } from "../../components/layout/route-guard";
import { ListToolbar } from "../../components/shared/FilterToolbar";
import { LoadError } from "../../components/shared/LoadError";
import { PageControls } from "../../components/shared/PageControls";
import { NewOrderButton } from "./new-order-button";
import { OrderFilters, filterLabels, type OrderFilter } from "./order-filters";
import { OrderRow } from "./order-row";
import { useCursorPages, useListSearch } from "../../hooks/useCursorPages";
import { useOrders } from "../../hooks/queries/useOrders";
import { useOnline } from "../../hooks/useOnline";
import { ApiError } from "../../lib/apiClient";
import { isTeamRefundFilter, type UserRole } from "@sales-app/shared";
import { TabHeader } from "../../components/layout/tab-header";
import { InboxBell } from "../notifications/notification-bell";
import { FieldDraftButton } from "./field-draft-button";

export function OrdersList({ role }: { role: UserRole }) {
  const field = role === "salesman";
  const pages = useCursorPages();
  const { input, setInput, search } = useListSearch(pages.reset);
  const [status, setStatus] = useState<OrderFilter>();
  const team = field && isTeamRefundFilter(status);
  const online = useOnline();
  const searching = input.trim() !== search;
  const list = useOrders(
    {
      ...pages.position,
      search,
      status,
    },
    !searching,
  );
  const { error, refetch, isFetching, isRefetching } = list;
  const data = searching ? undefined : list.data;
  const select = (next: OrderFilter) => {
    pages.reset();
    setStatus(next);
  };
  if (error instanceof ApiError && error.status === 403)
    return <AccessDenied />;
  const showResults =
    data && (data.orders.length > 0 || (online && !error && !isFetching));

  const refresh = (
    <Button
      variant="secondary"
      accessibilityLabel="Refresh orders"
      loading={online && isFetching}
      disabled={!online || searching}
      onPress={() => void refetch()}
      className="w-[48px] px-0 bg-transparent active:bg-stone-border"
    >
      {!(online && isFetching) && <Ionicons name="refresh-outline" size={22} />}
    </Button>
  );
  const queues = field
    ? (["pending_collection", "due"] as const)
    : (["order_review", "cancellation"] as const);

  return (
    <View className="flex-1 bg-canvas">
      {field && (
        <TabHeader
          title="Orders"
          subtitle={team ? "Team refunds" : "My orders"}
        >
          {refresh}
          <InboxBell />
        </TabHeader>
      )}
      <View
        className={
          field
            ? "flex-1 w-full max-w-2xl self-center"
            : "flex-1 w-full max-w-5xl self-center"
        }
      >
        <ListToolbar
          searchPlaceholder="Search by shop name"
          searchMaxLength={160}
          search={input}
          onSearchChange={setInput}
          active={!!status}
          filterLabel="Filter orders"
          filters={
            <OrderFilters role={role} status={status} onChange={select} />
          }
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
          onRefresh={online && !searching ? refetch : undefined}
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
                {field ? (
                  <FieldDraftButton />
                ) : (
                  <>
                    {refresh}
                    <NewOrderButton />
                  </>
                )}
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
                  queues.map((queue) => (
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
              ) : error && !searching ? (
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
            (searching || list.isPending) && online ? (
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
                      : field
                        ? "Choose a shop to take a phone order or start a visit."
                        : "Start with New Order to choose a shop and products."}
                </Text>
                {field && !search && !status && !pages.cursor && (
                  <Button onPress={() => router.navigate("/(salesman)/field")}>
                    Find a shop
                  </Button>
                )}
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
                  pathname: field
                    ? "/field/orders/[id]"
                    : "/(admin)/orders/[id]",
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
