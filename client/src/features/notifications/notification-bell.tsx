import { TouchableOpacity, View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Text } from "../../components/ui/text";
import { useThemeColor } from "../../components/ui/use-theme-color";
import { useOnline } from "../../hooks/useOnline";
import { useNotificationCount } from "../../hooks/queries/useNotifications";

export function InboxBell() {
  const { data, error, isFetching } = useNotificationCount();
  const online = useOnline();
  return (
    <NotificationBell
      count={isFetching ? undefined : data?.unreadCount}
      loading={online && isFetching}
      unavailable={!online || !!error}
    />
  );
}

export function NotificationBell({
  count,
  unavailable,
  loading,
}: {
  count?: number;
  unavailable: boolean;
  loading: boolean;
}) {
  const label = unavailable
    ? "Notifications, unread count unavailable"
    : count === undefined
      ? "Notifications"
      : `Notifications, ${count} unread`;
  return (
    <TouchableOpacity
      onPress={() => router.push("/notifications")}
      className="h-[48px] w-[48px] items-center justify-center rounded-full border border-stone-border bg-surface"
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityState={{ busy: loading }}
      accessibilityLabel={label}
    >
      <Ionicons
        name="notifications-outline"
        size={24}
        color={useThemeColor("midnight")}
      />
      {!unavailable && count !== undefined && count > 0 && (
        <View className="absolute -top-1 -right-1 min-w-5 min-h-5 items-center rounded-pill bg-ember-orange px-1">
          <Text
            variant="caption"
            color="midnight"
            className="font-body-semibold"
            selectable={false}
          >
            {count > 99 ? "99+" : count}
          </Text>
        </View>
      )}
    </TouchableOpacity>
  );
}
