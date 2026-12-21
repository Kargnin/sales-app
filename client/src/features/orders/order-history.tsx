import { View } from "react-native";
import type {
  OrderDetail,
  OrderHistoryEntry,
  SalesmanOrderDetail,
} from "@sales-app/shared";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { Text } from "../../components/ui/text";
import { formatCurrency } from "../../lib/format";
import { useAuthStore } from "../../stores/authStore";
import { methodLabels, type LedgerChoice } from "./ledger";
import {
  holdLabels,
  orderDate,
  orderReference,
  paymentLabels,
  refundLabels,
  stageLabels,
} from "./order-labels";

const eventLabels = {
  submitted: "Order submitted",
  fulfilment_advanced: "Fulfilment advanced",
  fulfilment_corrected: "Fulfilment corrected",
  admin_cancelled: "Order cancelled by Admin",
  retailer_cancelled: "Order cancelled by retailer",
  shop_rejected: "Order cancelled after shop rejection",
  cancellation_requested: "Cancellation requested",
  cancellation_approved: "Cancellation approved",
  cancellation_rejected: "Cancellation rejected",
  visit_accepted: "Visit accepted",
  visit_rejected: "Visit rejected",
  order_released: "Order released for fulfilment",
} satisfies Record<OrderHistoryEntry["eventType"], string>;

function useActorName(order: OrderDetail) {
  const user = useAuthStore((state) => state.user);
  return (id: string | null) => {
    if (id === null) return "Retailer";
    if ("creatorName" in order && id === order.createdByUserId)
      return order.creatorName;
    if (user?.id === id) return user.username;
    return "Member " + orderReference(id);
  };
}

type FieldEvent = SalesmanOrderDetail["history"][number];

function FieldHistory({ order }: { order: SalesmanOrderDetail }) {
  const stages: FieldEvent[] = [];
  const decisions: FieldEvent[] = [];
  const corrected = new Set<number>();
  for (const event of order.history) {
    if (event.supersedesVersion !== null)
      corrected.add(event.supersedesVersion);
    if (
      event.eventType === "submitted" ||
      event.eventType === "fulfilment_advanced" ||
      event.eventType === "fulfilment_corrected"
    ) {
      stages.push(event);
      if (event.eventType === "submitted" && event.activeHolds.length)
        decisions.push(event);
    } else {
      decisions.push(event);
    }
  }
  return (
    <>
      <Card className="gap-3">
        <Text variant="heading-sm" color="charcoal" role="heading">
          Fulfilment history
        </Text>
        {stages.map((event) => (
          <View
            key={event.version}
            className="gap-1 border-t border-stone-border pt-3"
          >
            <Text variant="label-medium" color="charcoal">
              {eventLabels[event.eventType]} ·{" "}
              {stageLabels[event.fulfilmentStage]}
              {corrected.has(event.version) && " · Corrected later"}
            </Text>
            <Text variant="caption">{orderDate(event.createdAt)}</Text>
          </View>
        ))}
      </Card>
      {decisions.length > 0 && (
        <Card className="gap-3">
          <Text variant="heading-sm" color="charcoal" role="heading">
            Holds and cancellation
          </Text>
          {order.cancellationRequest === "superseded" && (
            <Text>
              The cancellation request closed when the order was cancelled
              separately.
            </Text>
          )}
          {decisions.map((event) => (
            <View
              key={event.version}
              className="gap-1 border-t border-stone-border pt-3"
            >
              <Text variant="label-medium" color="charcoal">
                {eventLabels[event.eventType]}
              </Text>
              <Text variant="caption">{orderDate(event.createdAt)}</Text>
              <Text>
                {event.activeHolds.length > 0
                  ? "Holds at the time · " +
                    event.activeHolds.map((hold) => holdLabels[hold]).join(", ")
                  : "No holds remaining"}
              </Text>
            </View>
          ))}
        </Card>
      )}
    </>
  );
}

export function OrderHistory({ order }: { order: OrderDetail }) {
  const actorName = useActorName(order);
  if (!("allowedActions" in order)) {
    if (!order.history.length) return null;
    return <FieldHistory order={order} />;
  }
  return (
    <Card className="gap-3">
      <Text variant="heading-sm" color="charcoal" role="heading">
        Order history
      </Text>
      {order.cancellationRequest === "superseded" && (
        <Text>
          The cancellation request closed when the order was cancelled
          separately.
        </Text>
      )}
      {order.history.map((event) => (
        <View
          key={event.version}
          className="gap-1 border-t border-stone-border pt-3"
        >
          <Text variant="label-medium" color="charcoal">
            {eventLabels[event.eventType]} ·{" "}
            {stageLabels[event.fulfilmentStage]}
          </Text>
          <Text variant="caption">
            {orderDate(event.createdAt)}
            {" · "}
            {actorName(event.actorUserId)} · v{event.version}
          </Text>
          {event.supersedesVersion !== null && (
            <Text>
              Corrects the stage recorded in v{event.supersedesVersion}
            </Text>
          )}
          {event.reason && <Text>{event.reason}</Text>}
          {event.activeHolds.length > 0 && (
            <Text variant="caption">
              Holds ·{" "}
              {event.activeHolds.map((hold) => holdLabels[hold]).join(", ")}
            </Text>
          )}
        </View>
      ))}
    </Card>
  );
}

export function OrderItems({
  order,
  onNew,
}: {
  order: OrderDetail;
  onNew: () => void;
}) {
  return (
    <Card className="gap-3">
      <Text variant="heading-sm" color="charcoal" role="heading">
        Order items
      </Text>
      {order.items.map((line) => (
        <View
          key={line.productId}
          className="border-t border-stone-border pt-3 gap-1"
        >
          <Text variant="label-medium">{line.productNameSnapshot}</Text>
          <View className="flex-row flex-wrap justify-between gap-2">
            <Text>
              {line.quantity} × {formatCurrency(line.unitSellingPrice)}
            </Text>
            <Text variant="label-medium">{formatCurrency(line.subtotal)}</Text>
          </View>
        </View>
      ))}
      <View className="border-t border-stone-border pt-3 flex-row flex-wrap justify-between gap-2">
        <Text variant="heading-sm" color="midnight">
          Total
        </Text>
        <Text variant="heading-sm" color="midnight">
          {formatCurrency(order.totalAmount)}
        </Text>
      </View>
      {!("allowedActions" in order) ? (
        <Text variant="caption">
          Submitted items can’t be edited. Contact your Admin about any
          mistakes.
        </Text>
      ) : order.cancelledAt ? (
        <>
          <Text>
            For a replacement, review current products and prices in a separate
            order.
          </Text>
          <Button variant="secondary" onPress={onNew}>
            Start a new order
          </Button>
        </>
      ) : order.allowedActions.includes("cancel") ? (
        <Text variant="caption">
          To change these items, cancel the whole order before dispatch and
          review a new order.
        </Text>
      ) : null}
    </Card>
  );
}

export function OrderLedger({
  order,
  disabled,
  onChoose,
}: {
  order: OrderDetail;
  disabled: boolean;
  onChoose: (choice: LedgerChoice) => void;
}) {
  const actorName = useActorName(order);
  const admin = "corrections" in order ? order : null;

  function recorder(entry: OrderDetail["payments" | "refunds"][number]) {
    const date = "paymentDate" in entry ? entry.paymentDate : entry.createdAt;
    const receipt = "recordedByName" in entry ? entry : null;
    return (
      <>
        <Text variant="caption">
          {orderDate(date)} ·{" "}
          {receipt ? receipt.recordedByName : actorName(entry.recordedByUserId)}
        </Text>
        {receipt?.reference && <Text>Ref. {receipt.reference}</Text>}
        {receipt?.notes && <Text>{receipt.notes}</Text>}
      </>
    );
  }

  return (
    <>
      <Card className="gap-3">
        <Text variant="heading-sm" color="charcoal" role="heading">
          Payments
        </Text>
        <View className="gap-1">
          <View className="flex-row items-center gap-2">
            {order.paymentStatus === "partially_paid" && (
              <View className="size-2 rounded-full bg-warning" />
            )}
            <Text variant="label-medium" color="midnight">
              {paymentLabels[order.paymentStatus]}
            </Text>
          </View>
          <Text>Collected · {formatCurrency(order.paidAmount)}</Text>
          <Text>Outstanding · {formatCurrency(order.outstandingAmount)}</Text>
        </View>
        {!order.cancelledAt && order.outstandingAmount !== "0.00" && (
          <Button
            disabled={disabled}
            onPress={() => onChoose({ action: "payment" })}
          >
            Record payment
          </Button>
        )}
        {order.payments.length === 0 && <Text>No payments recorded.</Text>}
        {order.payments.map((payment) => (
          <View
            key={payment.id}
            className="border-t border-stone-border pt-3 gap-1"
          >
            <Text variant="label-medium">
              {formatCurrency(
                "amountPaid" in payment
                  ? payment.amountPaid
                  : payment.effectiveAmount,
              )}{" "}
              · {methodLabels[payment.paymentMethod]}
            </Text>
            {"amountPaid" in payment &&
              payment.effectiveAmount !== payment.amountPaid && (
                <Text variant="label-medium" color="midnight">
                  Effective · {formatCurrency(payment.effectiveAmount)}
                </Text>
              )}
            {recorder(payment)}
            {admin?.corrections
              .filter((entry) => entry.paymentId === payment.id)
              .map((entry) => (
                <View
                  key={entry.id}
                  className="border-l-2 border-stone-border pl-3 gap-1"
                >
                  <Text variant="label-medium">
                    Corrected to {formatCurrency(entry.effectiveAmount)}
                  </Text>
                  <Text variant="caption">
                    {orderDate(entry.createdAt)} ·{" "}
                    {actorName(entry.correctedByUserId)}
                  </Text>
                  <Text>{entry.reason}</Text>
                </View>
              ))}
            {admin?.canCorrectPayments && "amountPaid" in payment && (
              <Button
                className="mt-1 px-3"
                variant="secondary"
                disabled={disabled}
                accessibilityLabel={`Correct payment of ${formatCurrency(payment.amountPaid)} by ${payment.recordedByName} on ${orderDate(payment.paymentDate)}`}
                onPress={() => onChoose({ action: "correction", payment })}
              >
                Correct payment
              </Button>
            )}
          </View>
        ))}
      </Card>
      {order.refundStatus && (
        <Card className="gap-3">
          <Text variant="heading-sm" color="charcoal" role="heading">
            Refunds
          </Text>
          <View className="gap-1">
            <Text variant="label-medium" color="midnight">
              {refundLabels[order.refundStatus]}
            </Text>
            <Text>Refunded · {formatCurrency(order.refundedAmount)}</Text>
            <Text>Due back · {formatCurrency(order.refundDue)}</Text>
          </View>
          {order.refundDue !== "0.00" && (
            <Button
              disabled={disabled}
              onPress={() => onChoose({ action: "refund" })}
            >
              Record refund
            </Button>
          )}
          {order.refunds.map((entry) => (
            <View
              key={entry.id}
              className="gap-1 border-t border-stone-border pt-3"
            >
              <Text variant="label-medium">
                {formatCurrency(entry.amount)} ·{" "}
                {methodLabels[entry.refundMethod]}
              </Text>
              {recorder(entry)}
            </View>
          ))}
        </Card>
      )}
    </>
  );
}
