import { FlatList, View } from "react-native";
import { PageHeader } from "../src/components/layout/page-header";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  hasPermission,
  type UserRole,
  type Notification,
} from "@sales-app/shared";
import { router, type Href } from "expo-router";
import { AccessDenied, RouteGuard } from "../src/components/layout/route-guard";
import { PageControls } from "../src/components/shared/PageControls";
import { LoadError } from "../src/components/shared/LoadError";
import { Button } from "../src/components/ui/button";
import { Card } from "../src/components/ui/card";
import { Text } from "../src/components/ui/text";
import { NotificationRow } from "../src/features/notifications/notification-row";
import { useCursorPages } from "../src/hooks/useCursorPages";
import { useNotifications } from "../src/hooks/queries/useNotifications";

function destinationFor(role: UserRole, item: Notification): Href | null {
  // Shop decisions go to the registering Salesman. Read the current
  // submission even when the notice predates a correction or approval.
  if (hasPermission(role, "shops:read-submissions")) {
    return item.destination === "shop_detail"
      ? {
          pathname: "/field/shops/[shopId]",
          params: { shopId: item.relatedEntityId, source: "submissions" },
        }
      : null;
  }
  if (!hasPermission(role, "admin:access")) return null;
  switch (item.destination) {
    case "shop_review":
      return {
        pathname: "/shop-approvals/[id]",
        params: { id: item.relatedEntityId },
      };
    case "shop_detail":
      return {
        pathname: "/(admin)/shops/[id]",
        params: { id: item.relatedEntityId },
      };
    case "order_detail":
      return {
        pathname: "/(admin)/orders/[id]",
        params: { id: item.relatedEntityId },
      };
    case "visit_review":
      return { pathname: "/visits/[id]", params: { id: item.relatedEntityId } };
    case "visit_detail":
      return null;
  }
}

export default function NotificationsScreen() {
  return (
    <RouteGuard permission="notifications:read">
      {({ role }) => <Inbox role={role} />}
    </RouteGuard>
  );
}

function Inbox({ role }: { role: UserRole }) {
  const insets = useSafeAreaInsets();
  const pages = useCursorPages();
  const { list, mark, denied, online, readThrough } = useNotifications(pages);
  const { data, error, refetch, isFetching } = list;
  const rows = data?.notifications ?? [];
  if (denied) return <AccessDenied />;
  const refresh = () => (pages.cursor ? pages.reset() : void refetch());
  const disabled = !online || !!error || mark.isPending;
  const retry = mark.isError && mark.variables;
  return (
    <View className="flex-1 bg-canvas">
      <PageHeader
        title="Notifications"
        refreshing={isFetching}
        onRefresh={refresh}
      />
      <View className="flex-1 w-full max-w-2xl self-center px-4">
        <FlatList
          key={pages.cursor}
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
          data={rows}
          keyExtractor={(item) => item.id}
          refreshing={list.isRefetching}
          onRefresh={refresh}
          ListHeaderComponent={
            <View className="py-3 gap-3">
              {!online ? (
                <Text role="alert">
                  You’re offline. Reconnect to update notifications.
                </Text>
              ) : error ? (
                <LoadError
                  message={
                    data
                      ? "Couldn’t refresh. Showing saved notifications."
                      : "Couldn’t load notifications."
                  }
                  onRetry={refetch}
                />
              ) : retry ? (
                <LoadError
                  message="Couldn’t confirm the read status. Try again."
                  onRetry={() => mark.mutate(retry)}
                />
              ) : null}
              {data && (
                <View className="flex-row flex-wrap items-center justify-between gap-2">
                  <Text variant="label-medium" accessibilityLiveRegion="polite">
                    {data.unreadCount} unread
                  </Text>
                  {data.unreadCount > 0 && readThrough && !retry && (
                    <Button
                      className="px-4"
                      disabled={disabled}
                      loading={
                        mark.isPending && "readThrough" in mark.variables
                      }
                      onPress={() => mark.mutate({ readThrough })}
                    >
                      Mark all as read
                    </Button>
                  )}
                </View>
              )}
            </View>
          }
          ListEmptyComponent={
            list.isPending ? (
              <View
                accessible
                accessibilityLabel="Loading notifications"
                className="gap-3"
              >
                <View className="h-24 bg-stone-border rounded-10" />
                <View className="h-24 bg-stone-border rounded-10" />
              </View>
            ) : data ? (
              <Card className="gap-1">
                <Text color="charcoal" variant="heading-sm">
                  {pages.cursor
                    ? "No older notifications"
                    : "No notifications yet"}
                </Text>
                <Text>Updates about shops, visits and orders appear here.</Text>
              </Card>
            ) : null
          }
          renderItem={({ item, index }) => {
            const destination = destinationFor(role, item);
            return (
              <NotificationRow
                item={item}
                first={index === 0}
                last={index === rows.length - 1}
                disabled={disabled}
                pending={
                  mark.isPending &&
                  "id" in mark.variables &&
                  mark.variables.id === item.id
                }
                onOpen={
                  destination ? () => router.push(destination) : undefined
                }
                onMarkRead={() => mark.mutate({ id: item.id })}
              />
            );
          }}
          ListFooterComponent={
            (data || error) && (
              <View className="pt-4">
                <PageControls pages={pages} pagination={data?.pagination} />
              </View>
            )
          }
        />
      </View>
    </View>
  );
}
