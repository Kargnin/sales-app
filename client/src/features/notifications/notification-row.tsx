import { View } from "react-native";
import type { Notification } from "@sales-app/shared";
import { Button } from "../../components/ui/button";
import { Text } from "../../components/ui/text";
import { formatTimestamp } from "../../lib/format";
import { cn } from "../../lib/utils";

export function NotificationRow({
  item,
  first,
  last,
  disabled,
  pending,
  onMarkRead,
  onOpen,
}: {
  item: Notification;
  first: boolean;
  last: boolean;
  disabled?: boolean;
  pending?: boolean;
  onMarkRead?: () => void;
  onOpen?: () => void;
}) {
  return (
    <View
      className={cn(
        "bg-surface border-stone-border border-x border-b px-4 py-3 gap-1",
        first && "rounded-t-10 border-t",
        last && "rounded-b-10",
      )}
    >
      <View className="flex-row items-center gap-2">
        {!item.isRead && (
          <View className="w-2 h-2 rounded-full bg-ember-orange" />
        )}
        <Text
          variant="label-medium"
          color="midnight"
          accessibilityLabel={
            item.isRead ? item.title : `Unread, ${item.title}`
          }
          className={cn("flex-1", !item.isRead && "font-body-semibold")}
        >
          {item.title}
        </Text>
      </View>
      <Text>{item.message}</Text>
      <Text variant="caption">{formatTimestamp(item.createdAt)}</Text>
      {(onOpen || (onMarkRead && !item.isRead)) && (
        <View className="flex-row flex-wrap items-center gap-2 pt-2">
          {onOpen && (
            <Button variant="secondary" className="px-4" onPress={onOpen}>
              {item.destination === "shop_review"
                ? "Review shop"
                : item.destination === "visit_review" ||
                    item.destination === "visit_detail"
                  ? "View visit"
                  : item.destination === "order_detail"
                    ? "View order"
                    : "View shop"}
            </Button>
          )}
          {onMarkRead && !item.isRead && (
            <Button
              variant="secondary"
              className="bg-surface px-3"
              loading={pending}
              disabled={disabled}
              onPress={onMarkRead}
            >
              Mark as read
            </Button>
          )}
        </View>
      )}
    </View>
  );
}
