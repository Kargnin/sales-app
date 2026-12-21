import { View } from "react-native";
import type { UserRole } from "@sales-app/shared";
import { Button } from "../../components/ui/button";
import { Text } from "../../components/ui/text";
import type { useOrders } from "../../hooks/queries/useOrders";
import {
  holdLabels,
  paymentLabels,
  refundLabels,
  stageLabels,
} from "./order-labels";

export type OrderFilter = Parameters<typeof useOrders>[0]["status"];

export const filterLabels = {
  ...stageLabels,
  ...paymentLabels,
  ...refundLabels,
  ...holdLabels,
  cancellation: "Cancellation requests",
  pending_collection: "Pending collection",
  cancelled: "Cancelled",
} satisfies Record<NonNullable<OrderFilter>, string>;

const groups = [
  ["Holds", ["order_review", "cancellation", "visit_review"]],
  [
    "Fulfilment",
    [
      "not_started",
      "preparing",
      "ready_for_dispatch",
      "dispatched",
      "delivered",
      "cancelled",
    ],
  ],
  ["Payment", ["pending_collection", "unpaid", "partially_paid", "paid"]],
  ["Refund", ["due", "partially_refunded", "refunded", "not_required"]],
] as const;

export function OrderFilters({
  role,
  status,
  onChange,
}: {
  role: UserRole;
  status: OrderFilter;
  onChange: (next: OrderFilter) => void;
}) {
  return (
    <>
      <Button
        variant={!status ? "primary" : "secondary"}
        accessibilityState={{ selected: !status }}
        onPress={() => onChange(undefined)}
      >
        {role === "salesman" ? "All my orders" : "All orders"}
      </Button>
      {groups.map(([heading, options]) => (
        <View key={heading} className="gap-2">
          <Text variant="heading-sm" color="charcoal" role="heading">
            {heading}
          </Text>
          {role === "salesman" && heading === "Refund" && (
            <Text>
              Refund due, Partially refunded and Refunded include orders from
              your whole team.
            </Text>
          )}
          <View className="flex-row flex-wrap gap-2">
            {options.map((value) => (
              <Button
                key={value}
                className="px-3"
                variant={status === value ? "primary" : "secondary"}
                accessibilityLabel={`Filter ${filterLabels[value]}`}
                accessibilityState={{ selected: status === value }}
                onPress={() => onChange(status === value ? undefined : value)}
              >
                {filterLabels[value]}
              </Button>
            ))}
          </View>
        </View>
      ))}
    </>
  );
}
