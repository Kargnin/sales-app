import { FlatList, View, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { hasPermission } from "@sales-app/shared";
import { AccessDenied, RouteGuard } from "../src/components/layout/route-guard";
import { PageControls } from "../src/components/shared/PageControls";
import { LoadError } from "../src/components/shared/LoadError";
import { Button } from "../src/components/ui/button";
import { Card } from "../src/components/ui/card";
import { Text } from "../src/components/ui/text";
import { NotificationRow } from "../src/features/notifications/notification-row";
import { useCursorPages } from "../src/hooks/useCursorPages";
import { useNotifications } from "../src/hooks/queries/useNotifications";

export default function NotificationsScreen() {
  return (
    <RouteGuard permission="admin:access">
      {(user) =>
        hasPermission(user.role, "notifications:read") ? (
          <Inbox />
        ) : (
          <AccessDenied />
        )
      }
    </RouteGuard>
  );
}

function Inbox() {
  const insets = useSafeAreaInsets();
  const pages = useCursorPages();
  const { list, mark, denied, online, readThrough } = useNotifications(pages);
  const { data, error, refetch, isFetching } = list;
  const rows = data?.notifications ?? [];
  if (denied) return <AccessDenied />;
  const refresh = () => (pages.cursor ? pages.reset() : void refetch());
  const disabled = !online || !!error || mark.isPending;
  const retry = mark.isError && mark.variables;
  const back = router.canGoBack();
  return (
    <View className="flex-1 bg-canvas">
      <View
        className="flex-row items-center gap-3 px-4 border-b border-stone-border"
        style={{ paddingTop: insets.top + 12, paddingBottom: 12 }}
      >
        <TouchableOpacity
          className="h-12 w-12 items-center justify-center rounded-full border border-stone-border bg-surface"
          accessibilityRole="button"
          accessibilityLabel={back ? "Back" : "Dashboard"}
          onPress={() =>
            back ? router.back() : router.replace("/(admin)/dashboard")
          }
        >
          <Ionicons name={back ? "arrow-back" : "grid-outline"} size={22} />
        </TouchableOpacity>
        <Text
          variant="heading"
          role="heading"
          color="charcoal"
          className="flex-1 min-w-0 text-[21px] leading-[26px]"
        >
          Notifications
        </Text>
        <TouchableOpacity
          className="h-12 w-12 items-center justify-center"
          accessibilityRole="button"
          accessibilityLabel="Refresh"
          accessibilityState={{ disabled: isFetching, busy: isFetching }}
          disabled={isFetching}
          onPress={refresh}
        >
          <Ionicons name="refresh-outline" size={22} />
        </TouchableOpacity>
      </View>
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
          renderItem={({ item, index }) => (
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
              onMarkRead={() => mark.mutate({ id: item.id })}
            />
          )}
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
