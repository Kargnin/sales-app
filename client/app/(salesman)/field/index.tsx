import { router } from "expo-router";
import { View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { TabScreen } from "../../../src/components/layout/TabScreen";
import { TabHeader, greeting } from "../../../src/components/layout/tab-header";
import { AccessDenied } from "../../../src/components/layout/route-guard";
import { LoadError } from "../../../src/components/shared/LoadError";
import { Button } from "../../../src/components/ui/button";
import { Card } from "../../../src/components/ui/card";
import { Text } from "../../../src/components/ui/text";
import { NotificationBell } from "../../../src/features/notifications/notification-bell";
import { NotificationRow } from "../../../src/features/notifications/notification-row";
import { useNotifications } from "../../../src/hooks/queries/useNotifications";
import { useCursorPages } from "../../../src/hooks/useCursorPages";
import { useAuthStore } from "../../../src/stores/authStore";

export default function FieldActivity() {
  const user = useAuthStore((state) => state.user);
  // Preview the inbox's first page. Its count and rows share one server read.
  const { list, denied, online } = useNotifications(useCursorPages());
  const { data, error, refetch, isFetching } = list;
  if (!user) return null;
  if (denied) return <AccessDenied />;
  const recent = data?.notifications.slice(0, 3);

  return (
    <TabScreen
      header={
        <TabHeader
          title={greeting(user.username)}
          subtitle={user.tenantName}
          avatar={{
            label: "Open my account",
            onPress: () => router.navigate("/(salesman)/field/me"),
          }}
        >
          <NotificationBell
            count={data?.unreadCount}
            unavailable={!online || !!error}
          />
        </TabHeader>
      }
      contentClassName="w-full max-w-2xl self-center px-4 py-3 gap-3"
    >
      <View className="flex-row items-center justify-between gap-2">
        <Text
          role="heading"
          variant="heading"
          color="midnight"
          className="shrink"
        >
          Recent activity
        </Text>
        <Button
          variant="secondary"
          className="w-[48px] px-0 bg-transparent active:bg-stone-border"
          accessibilityLabel="Refresh activity"
          disabled={!online || isFetching}
          onPress={() => refetch()}
        >
          <Ionicons name="refresh-outline" size={22} />
        </Button>
      </View>
      {!online ? (
        <Text role="alert">
          You’re offline. Reconnect to refresh your activity.
        </Text>
      ) : error ? (
        <LoadError
          message={
            data
              ? "Couldn’t refresh. Showing saved activity."
              : "Couldn’t load activity. Check your connection and retry."
          }
          onRetry={refetch}
        />
      ) : list.isPending ? (
        <View
          accessible
          accessibilityLabel="Loading activity"
          className="h-24 rounded-10 bg-stone-border"
        />
      ) : null}
      {recent &&
        (recent.length ? (
          <>
            <View>
              {recent.map((item, index) => (
                <NotificationRow
                  key={item.id}
                  item={item}
                  first={index === 0}
                  last={index === recent.length - 1}
                />
              ))}
            </View>
            <Button onPress={() => router.push("/notifications")}>
              Open inbox
            </Button>
          </>
        ) : (
          <Card className="gap-1">
            <Text variant="heading-sm" color="midnight">
              No updates yet
            </Text>
            <Text>
              Updates about your shops, visits and orders will appear here.
            </Text>
          </Card>
        ))}
    </TabScreen>
  );
}
