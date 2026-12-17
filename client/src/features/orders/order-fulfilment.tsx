import { View, useWindowDimensions } from "react-native";
import type {
  AdminOrderDetail,
  OrderTransitionAction,
  Visit,
} from "@sales-app/shared";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { Text } from "../../components/ui/text";
import { formatCurrency } from "../../lib/format";
import { cn } from "../../lib/utils";
import { actionLabels, stages } from "./order-confirmation";
import {
  holdLabels,
  intakeLabels,
  orderDate,
  orderReference,
  refundLabels,
  stageLabels,
} from "./order-labels";

const reviewLabels = {
  review_required: "Needs review",
  auto_verified: "Automatically verified",
  admin_accepted: "Accepted by Admin",
  admin_rejected: "Rejected by Admin",
};

const evidenceLabels = {
  missing_readings: "Missing GPS readings",
  missing_photo: "Missing live photo",
  untrusted_shop: "Untrusted shop location",
  approximate_permission: "Approximate location only",
  mocked_location: "Mock location detected",
  unknown_mock_signal: "Couldn’t verify mock location status",
  insufficient_accuracy: "Low GPS accuracy",
  stale_reading: "Outdated GPS reading",
  invalid_fix_time: "Invalid GPS time",
  outside_radius: "Outside shop radius",
  readings_too_close_in_time: "GPS readings too close in time",
  inconsistent_readings: "Inconsistent GPS readings",
} satisfies Record<Visit["failureReasons"][number], string>;

function Progress({ order }: { order: AdminOrderDetail }) {
  const { width, fontScale } = useWindowDimensions();
  const horizontal = width >= 640 && fontScale <= 1.3;
  const current = stages.indexOf(order.fulfilmentStage);
  return (
    <View className={horizontal ? "flex-row" : "gap-1"}>
      {stages.map((stage, index) => (
        <View
          key={stage}
          className={
            horizontal ? "flex-1 gap-2" : "flex-row items-center gap-3"
          }
        >
          <View className="flex-row items-center">
            {horizontal && (
              <View
                className={cn(
                  "h-0.5 flex-1",
                  !index
                    ? "bg-transparent"
                    : index <= current
                      ? "bg-midnight"
                      : "bg-stone-border",
                )}
              />
            )}
            <View
              className={cn(
                "size-3 rounded-full border",
                index === current
                  ? "border-ember-orange bg-ember-orange"
                  : index < current
                    ? "border-midnight bg-midnight"
                    : "border-ash",
              )}
            />
            {horizontal && (
              <View
                className={cn(
                  "h-0.5 flex-1",
                  index === stages.length - 1
                    ? "bg-transparent"
                    : index < current
                      ? "bg-midnight"
                      : "bg-stone-border",
                )}
              />
            )}
          </View>
          <Text
            variant={index === current ? "label-medium" : "body"}
            className={cn(
              horizontal ? "text-center" : "flex-1",
              index === current && "font-body-semibold",
            )}
          >
            {stageLabels[stage]}
            {index === current &&
              (order.cancelledAt ? " · Stopped" : " · Current")}
          </Text>
        </View>
      ))}
    </View>
  );
}

function VisitDetails({ order }: { order: AdminOrderDetail }) {
  const { visit, visitId } = order;
  if (!visit || !visitId) return null;
  const rejection = order.history.find(
    (entry) => entry.eventType === "visit_rejected",
  );
  return (
    <View className="border-t border-stone-border pt-3 gap-1">
      <Text variant="label-medium">
        Visit {orderReference(visitId)} · {reviewLabels[visit.reviewStatus]}
      </Text>
      <Text variant="caption">
        {orderDate(visit.startedAt)} ·{" "}
        {visit.hadLivePhoto
          ? "Live photo captured"
          : "No photo" +
            (visit.missingPhotoReason
              ? ` (${visit.missingPhotoReason.replaceAll("_", " ")})`
              : "")}
      </Text>
      {visit.failureReasons.length > 0 && (
        <Text>
          {visit.failureReasons
            .map((reason) => evidenceLabels[reason])
            .join(" · ")}
        </Text>
      )}
      {rejection && (
        <Text>
          Rejected {orderDate(rejection.createdAt)} · {rejection.reason}
        </Text>
      )}
    </View>
  );
}

export function OrderFulfilment({
  order,
  disabled,
  onChoose,
}: {
  order: AdminOrderDetail;
  disabled: boolean;
  onChoose: (action: OrderTransitionAction) => void;
}) {
  const { allowedActions, activeHolds } = order;
  const { width, fontScale } = useWindowDimensions();
  const actionsLayout =
    width >= 640 && fontScale <= 1.3 ? "flex-row flex-wrap gap-2" : "gap-2";
  const request = order.history.find(
    (event) => event.eventType === "cancellation_requested",
  );
  const next = allowedActions.find((action) =>
    ["start-preparing", "ready-for-dispatch", "dispatch", "deliver"].includes(
      action,
    ),
  );

  function button(action: OrderTransitionAction, primary = false) {
    return (
      allowedActions.includes(action) && (
        <Button
          variant={primary ? "primary" : "secondary"}
          className="px-4"
          disabled={disabled}
          onPress={() => onChoose(action)}
        >
          {actionLabels[action]}
        </Button>
      )
    );
  }

  return (
    <Card className="gap-4">
      <View className="gap-2">
        <Text variant="display" role="heading" color="midnight">
          {order.shopName}
        </Text>
        <Text>
          Submitted {orderDate(order.createdAt)} ·{" "}
          {intakeLabels[order.intakeMethod]}
        </Text>
        <Text variant="label-medium">
          Created by {order.creatorName} (
          {order.creatorRole === "admin" ? "Admin" : "Salesman"})
        </Text>
      </View>
      {order.cancelledAt && (
        <View className="rounded-10 bg-mascot-peach gap-1 p-3">
          <Text color="midnight" variant="label-medium">
            Cancelled {orderDate(order.cancelledAt)}
          </Text>
          {order.refundStatus && (
            <Text color="midnight">
              {refundLabels[order.refundStatus]}
              {order.refundDue !== "0.00" &&
                ` · Return ${formatCurrency(order.refundDue)} to the retailer`}
            </Text>
          )}
        </View>
      )}
      <VisitDetails order={order} />
      <View className="border-t border-stone-border pt-3 gap-3">
        <Text role="heading" variant="heading-sm" color="charcoal">
          Fulfilment
        </Text>
        <Progress order={order} />
        <Text variant="caption">
          Dispatch means physical departure from the warehouse or pickup. Orders
          can’t be cancelled after dispatch.
        </Text>
      </View>
      {activeHolds.map((hold) => (
        <View key={hold} className="border-l-2 border-ember-orange pl-3 gap-2">
          <Text variant="label-medium" color="midnight">
            {holdLabels[hold]} hold
          </Text>
          {hold === "visit_review" && (
            <Text>An Admin must review the linked visit separately.</Text>
          )}
          {hold === "order_review" && (
            <>
              <Text>
                The linked visit was rejected. Decide whether this order should
                still go ahead.
              </Text>
              {button("release-for-fulfilment", true)}
            </>
          )}
          {hold === "cancellation" && (
            <>
              {request && (
                <Text>
                  Retailer requested cancellation {orderDate(request.createdAt)}{" "}
                  while the order was at “{stageLabels[request.fulfilmentStage]}
                  ”.
                </Text>
              )}
              <View className={actionsLayout}>
                {button("approve-cancellation", true)}
                {button("reject-cancellation")}
              </View>
            </>
          )}
        </View>
      ))}
      {order.allowedActions.length > 0 && (
        <View className={actionsLayout}>
          {next && button(next, true)}
          {button("correct-fulfilment")}
          {button("cancel")}
        </View>
      )}
    </Card>
  );
}
