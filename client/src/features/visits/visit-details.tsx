import { View } from "react-native";
import type { AdminVisitDetail, OrderListItem } from "@sales-app/shared";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { Text } from "../../components/ui/text";
import { formatCurrency, formatTimestamp } from "../../lib/format";
import {
  holdLabels,
  orderReference,
  stageLabels,
} from "../orders/order-labels";
import {
  evidenceLabels,
  sessionLabels,
  verificationLabel,
} from "./visit-labels";

export function VisitSummary({
  visit,
  onShop,
  onSalesman,
}: {
  visit: AdminVisitDetail;
  onShop: () => void;
  onSalesman: () => void;
}) {
  return (
    <Card className="gap-3">
      <View className="gap-1">
        <Text variant="heading" color="midnight" role="heading">
          {visit.shopName}
        </Text>
        <Text variant="label-medium">{visit.salesmanName}</Text>
        <Text>Started {formatTimestamp(visit.startedAt)}</Text>
      </View>
      <View className="gap-1 border-t border-stone-border pt-3">
        <Text variant="label-medium" color="midnight">
          {sessionLabels[visit.sessionStatus]} · {verificationLabel(visit)}
        </Text>
        <Text>
          {visit.endedAt
            ? `Ended ${formatTimestamp(visit.endedAt)}`
            : `Expires ${formatTimestamp(visit.expiresAt)}`}{" "}
          · {visit.timeoutMinutes} min timeout
        </Text>
        {visit.forceCloseReason && (
          <Text>Force-closed by Admin · {visit.forceCloseReason}</Text>
        )}
        {visit.lateCompletedAt && (
          <Text>
            Late submission {formatTimestamp(visit.lateCompletedAt)}. The
            session stayed closed.
          </Text>
        )}
        {visit.resolvedAt && (
          <Text>Resolved {formatTimestamp(visit.resolvedAt)}</Text>
        )}
        {visit.reviewReason && (
          <Text>Decision reason · {visit.reviewReason}</Text>
        )}
      </View>
      {visit.failureReasons.length > 0 && (
        <View className="border-l-2 border-ember-orange pl-3 gap-1">
          <Text variant="label-medium" color="midnight">
            Why automatic verification failed
          </Text>
          {visit.failureReasons.map((reason) => (
            <Text key={reason}>{evidenceLabels[reason]}</Text>
          ))}
        </View>
      )}
      <View className="rounded-10 bg-surface-recessed p-3 gap-1">
        <Text variant="label-medium" color="charcoal">
          Salesman’s notes
        </Text>
        <Text>
          {visit.evidence
            ? visit.notes || "No notes recorded."
            : "Notes unavailable."}
        </Text>
      </View>
      <View className="flex-row flex-wrap gap-2">
        <Button className="grow px-3" variant="secondary" onPress={onShop}>
          View shop
        </Button>
        <Button className="grow px-3" variant="secondary" onPress={onSalesman}>
          View Salesman
        </Button>
      </View>
    </Card>
  );
}

export function LinkedOrder({
  order,
  onOrder,
}: {
  order: OrderListItem | null;
  onOrder: (id: string) => void;
}) {
  return (
    <Card className="gap-2">
      <Text variant="heading-sm" color="charcoal" role="heading">
        Linked order
      </Text>
      {order ? (
        <>
          <Text variant="label-medium" color="midnight">
            {orderReference(order.id)} · {formatCurrency(order.totalAmount)}
          </Text>
          <Text>
            {order.cancelledAt
              ? "Cancelled"
              : stageLabels[order.fulfilmentStage]}
          </Text>
          {order.activeHolds.length ? (
            order.activeHolds.map((hold) => (
              <Text key={hold} className="border-l-2 border-ember-orange pl-3">
                {holdLabels[hold]} hold
              </Text>
            ))
          ) : (
            <Text>No active holds</Text>
          )}
          {order.activeHolds.includes("order_review") && (
            <Text>
              Decide separately whether to release or cancel this order.
            </Text>
          )}
          <Button variant="secondary" onPress={() => onOrder(order.id)}>
            View order
          </Button>
        </>
      ) : (
        <Text>No order linked.</Text>
      )}
    </Card>
  );
}
