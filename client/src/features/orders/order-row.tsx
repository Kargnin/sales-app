import { Pressable, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { OrderListItem } from "@sales-app/shared";
import { Text } from "../../components/ui/text";
import { formatCurrency } from "../../lib/format";
import { cn } from "../../lib/utils";
import {
  holdLabels,
  orderDate,
  orderReference,
  paymentLabels,
  refundLabels,
  stageLabels,
} from "./order-labels";

export function OrderRow({
  order,
  first,
  last,
  onPress,
}: {
  order: OrderListItem;
  first: boolean;
  last: boolean;
  onPress: () => void;
}) {
  const reference = orderReference(order.id);
  const date = orderDate(order.createdAt);
  const stage = stageLabels[order.fulfilmentStage];
  const amount = formatCurrency(order.totalAmount);
  const payment = paymentLabels[order.paymentStatus];
  const refund = order.refundStatus && refundLabels[order.refundStatus];
  const money = [
    payment,
    order.outstandingAmount !== "0.00" &&
    order.paymentStatus === "partially_paid"
      ? `${formatCurrency(order.outstandingAmount)} outstanding`
      : null,
    refund,
    order.refundDue !== "0.00"
      ? `${formatCurrency(order.refundDue)} to return`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const holds = order.cancelledAt
    ? []
    : order.activeHolds.map((hold) => holdLabels[hold]);
  const progress = order.cancelledAt ? `Cancelled · ${stage}` : stage;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        `Order ${reference}`,
        order.shopName,
        date,
        amount,
        progress,
        ...holds,
        money,
      ].join(", ")}
      onPress={onPress}
      className={cn(
        "bg-surface border-stone-border border-x border-b p-4 flex-row items-center gap-2 active:bg-surface-recessed",
        first && "rounded-t-10 border-t",
        last && "rounded-b-10",
      )}
    >
      <View className="flex-1 gap-2 md:flex-row md:items-center md:gap-4">
        <View className="gap-1 md:flex-1">
          <Text
            color="midnight"
            className="font-body-semibold"
            numberOfLines={2}
          >
            {order.shopName}
          </Text>
          <Text variant="caption">
            {reference} · {date}
          </Text>
        </View>
        <View className="flex-row flex-wrap gap-2 md:flex-1">
          <Text
            variant="caption"
            color="midnight"
            className={cn(
              "px-2 py-1 rounded-pill font-body-medium",
              order.cancelledAt
                ? "bg-mascot-peach"
                : order.fulfilmentStage === "delivered"
                  ? "bg-success/15"
                  : "bg-stone-border",
            )}
          >
            {progress}
          </Text>
          {holds.map((label) => (
            <Text
              key={label}
              variant="caption"
              color="midnight"
              className="bg-warning/20 px-2 py-1 rounded-pill font-body-medium"
            >
              {label}
            </Text>
          ))}
        </View>
        <View className="flex-row flex-wrap gap-x-3 items-center justify-between md:flex-1 md:flex-col md:flex-nowrap md:items-end">
          <Text color="midnight" className="font-body-semibold tabular-nums">
            {amount}
          </Text>
          <View className="flex-row items-center gap-1 shrink">
            {order.paymentStatus === "partially_paid" && (
              <View className="size-2 rounded-full bg-warning" />
            )}
            <Text variant="caption" className="shrink md:text-right">
              {money}
            </Text>
          </View>
        </View>
      </View>
      <Ionicons name="chevron-forward" size={18} />
    </Pressable>
  );
}
