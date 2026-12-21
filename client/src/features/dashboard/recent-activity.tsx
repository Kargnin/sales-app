import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { OrderListItem, VisitListItem } from "@sales-app/shared";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { Text } from "../../components/ui/text";
import { cn } from "../../lib/utils";
import { formatCurrency } from "../../lib/format";
import { orderDate, orderReference, stageLabels } from "../orders/order-labels";
import { sessionLabels, verificationLabel } from "../visits/visit-labels";

export function RecentActivity({
  kind,
  loading,
  current,
  items,
  onViewAll,
  onOpen,
  children,
}: {
  kind: "orders" | "visits";
  loading: boolean;
  current: boolean;
  items: (OrderListItem | VisitListItem)[] | undefined;
  onOpen: (id: string) => void;
  onViewAll: () => void;
  children: ReactNode;
}) {
  return (
    <View className="gap-2 min-w-0 md:flex-1">
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <Text role="heading" variant="heading-sm" color="charcoal">
          Recent {kind}
        </Text>
        <Button
          variant="secondary"
          accessibilityLabel={`View all ${kind}`}
          className="px-3 bg-transparent active:bg-stone-border"
          onPress={onViewAll}
        >
          <Text variant="label-medium" color="midnight">
            View all
          </Text>
          <Ionicons name="arrow-forward" size={18} />
        </Button>
      </View>
      {loading && (
        <View
          accessible
          accessibilityLabel={`Loading recent ${kind}`}
          className="bg-stone-border h-48 rounded-10"
        />
      )}
      {children}
      {current && items?.length === 0 && (
        <Card className="gap-2">
          <Text variant="label-medium" color="midnight">
            No {kind} yet
          </Text>
          <Text>
            {kind === "orders"
              ? "Submitted orders will appear here."
              : "Visits appear when a Salesman checks in."}
          </Text>
        </Card>
      )}
      {!!items?.length && (
        <Card className="p-0 overflow-hidden">
          {items.map((item, i) => (
            <ActivityRow
              key={item.id}
              item={item}
              onPress={() => onOpen(item.id)}
              first={i === 0}
            />
          ))}
        </Card>
      )}
    </View>
  );
}

function ActivityRow({
  item,
  onPress,
  first,
}: {
  item: OrderListItem | VisitListItem;
  onPress: () => void;
  first: boolean;
}) {
  const order = "totalAmount" in item;
  const detail = order ? orderReference(item.id) : item.salesmanName;
  const date = orderDate(order ? item.createdAt : item.startedAt);
  const amount = order && formatCurrency(item.totalAmount);
  const attention = order
    ? !item.cancelledAt && item.activeHolds.length > 0
    : item.canReview;
  const status = order
    ? item.cancelledAt
      ? "Cancelled"
      : attention
        ? "On hold"
        : stageLabels[item.fulfilmentStage]
    : verificationLabel(item);
  const session =
    !order && item.sessionStatus !== "completed"
      ? sessionLabels[item.sessionStatus]
      : null;
  const label = order
    ? `Order ${detail}, ${item.shopName}, ${amount}`
    : `View visit at ${item.shopName}, ${detail}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[label, date, session, status]
        .filter(Boolean)
        .join(", ")}
      className={cn(
        "p-4 flex-row items-center gap-2 active:bg-surface-recessed",
        !first && "border-t border-stone-border",
      )}
      onPress={onPress}
    >
      <View className="flex-1 min-w-0 gap-1">
        <View className="flex-row flex-wrap justify-between gap-x-2 gap-y-1">
          <Text color="midnight" className="font-body-semibold shrink">
            {item.shopName}
          </Text>
          {amount && (
            <Text
              variant="label-medium"
              color="midnight"
              className="font-body-semibold tabular-nums shrink"
            >
              {amount}
            </Text>
          )}
        </View>
        <View className="flex-row flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <Text className="shrink">{detail}</Text>
          <Text
            variant="label-medium"
            color="midnight"
            className={cn(
              "shrink",
              attention && "bg-mascot-peach rounded-pill px-3 py-1",
            )}
          >
            {status}
          </Text>
        </View>
        <Text variant="caption">{session ? `${date} · ${session}` : date}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} />
    </Pressable>
  );
}
