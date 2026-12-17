import { View } from "react-native";
import { router, type Href } from "expo-router";
import type { Notification } from "@sales-app/shared";
import { Button } from "../../components/ui/button";
import { Text } from "../../components/ui/text";
import { cn } from "../../lib/utils";

function destinationFor(item: Notification): Href | null {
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

export function NotificationRow({
  item,
  first,
  last,
  disabled,
  pending,
  onMarkRead,
}: {
  item: Notification;
  first: boolean;
  last: boolean;
  disabled: boolean;
  pending: boolean;
  onMarkRead: () => void;
}) {
  const destination = destinationFor(item);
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
      <Text variant="caption">{new Date(item.createdAt).toLocaleString()}</Text>
      {(destination || !item.isRead) && (
        <View className="flex-row flex-wrap items-center gap-2 pt-2">
          {destination && (
            <Button
              variant="secondary"
              className="px-4"
              onPress={() => router.push(destination)}
            >
              {item.destination === "shop_review"
                ? "Review shop"
                : item.destination === "visit_review"
                  ? "View visit"
                  : item.destination === "order_detail"
                    ? "View order"
                    : "View shop"}
            </Button>
          )}
          {!item.isRead && (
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
