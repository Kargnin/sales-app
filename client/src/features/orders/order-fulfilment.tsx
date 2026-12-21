import { View, useWindowDimensions } from "react-native";
import { router } from "expo-router";
import type {
  AdminOrderDetail,
  OrderDetail,
  OrderTransitionAction,
  SalesmanOrderDetail,
  User,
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
  rejectedVisitOrderOutcome,
  stageLabels,
} from "./order-labels";
import { evidenceLabels, reviewLabels } from "../visits/visit-labels";

function Progress({ order }: { order: OrderDetail }) {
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
      <Button
        variant="secondary"
        onPress={() =>
          router.push({ pathname: "/visits/[id]", params: { id: visitId } })
        }
      >
        View visit
      </Button>
    </View>
  );
}

function FieldVisitDetails({ order }: { order: SalesmanOrderDetail }) {
  const { visit, visitId } = order;
  if (!visit || !visitId) return null;
  return (
    <View className="border-t border-stone-border pt-3 gap-2">
      <Text role="heading" variant="heading-sm" color="charcoal">
        Visit verification
      </Text>
      <Text>
        Linked visit {orderReference(visitId)} · Started{" "}
        {orderDate(visit.startedAt)}
      </Text>
      {visit.lateCompletedAt && (
        <Text>Late completion received {orderDate(visit.lateCompletedAt)}</Text>
      )}
      <Text variant="label-medium" color="midnight">
        {reviewLabels[visit.reviewStatus]}
        {visit.resolvedAt && " · " + orderDate(visit.resolvedAt)}
      </Text>
      {visit.reviewStatus === "admin_rejected" && (
        <Text>{rejectedVisitOrderOutcome(order)}</Text>
      )}
      <Button
        variant="secondary"
        onPress={() =>
          router.push({
            pathname: "/field/visits/[visitId]",
            params: { visitId },
          })
        }
      >
        View visit
      </Button>
    </View>
  );
}

export function OrderFulfilment({
  order,
  user,
  disabled,
  onChoose,
}: {
  order: OrderDetail;
  user: User;
  disabled: boolean;
  onChoose: (action: OrderTransitionAction) => void;
}) {
  const { activeHolds } = order;
  const admin = "allowedActions" in order ? order : null;
  const creator = order.createdByUserId === user.id;
  const { width, fontScale } = useWindowDimensions();
  const actionsLayout =
    width >= 640 && fontScale <= 1.3 ? "flex-row flex-wrap gap-2" : "gap-2";
  const request = order.history.find(
    (event) => event.eventType === "cancellation_requested",
  );
  const next = admin?.allowedActions.find((action) =>
    ["start-preparing", "ready-for-dispatch", "dispatch", "deliver"].includes(
      action,
    ),
  );

  function button(action: OrderTransitionAction, primary = false) {
    return (
      admin?.allowedActions.includes(action) && (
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
        {admin ? (
          <Text variant="label-medium">
            Created by {admin.creatorName} (
            {admin.creatorRole === "admin" ? "Admin" : "Salesman"})
          </Text>
        ) : (
          <>
            <Text variant="label-medium">
              {creator
                ? `Created by you · ${user.username}`
                : `Created by member ${orderReference(order.createdByUserId)}`}
            </Text>
            <Text variant="heading-sm" color="midnight" selectable>
              Order total · {formatCurrency(order.totalAmount)}
            </Text>
            {"shopAvailable" in order &&
              (order.shopAvailable ? (
                <Button
                  variant="secondary"
                  onPress={() =>
                    router.push({
                      pathname: "/field/shops/[shopId]",
                      params: { shopId: order.shopId },
                    })
                  }
                >
                  View shop
                </Button>
              ) : (
                <Text>This shop is no longer available.</Text>
              ))}
          </>
        )}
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
      {admin && <VisitDetails order={admin} />}
      {creator && "shopAvailable" in order && (
        <FieldVisitDetails order={order} />
      )}
      <View className="border-t border-stone-border pt-3 gap-3">
        <Text role="heading" variant="heading-sm" color="charcoal">
          Fulfilment
        </Text>
        <Progress order={order} />
        {creator &&
          !admin &&
          order.history.some(
            (event) => event.eventType === "fulfilment_corrected",
          ) && (
            <Text>
              An Admin corrected an earlier stage. See fulfilment history below.
            </Text>
          )}
        {admin && (
          <Text variant="caption">
            Dispatch means physical departure from the warehouse or pickup.
            Orders can’t be cancelled after dispatch.
          </Text>
        )}
      </View>
      {(admin || (creator && !order.cancelledAt)) &&
        activeHolds.map((hold) => (
          <View
            key={hold}
            className="border-l-2 border-ember-orange pl-3 gap-2"
          >
            <Text variant="label-medium" color="midnight">
              {holdLabels[hold]} hold
            </Text>
            {hold === "visit_review" && (
              <Text>An Admin must review the linked visit separately.</Text>
            )}
            {hold === "order_review" && (
              <>
                {admin && (
                  <Text>
                    The linked visit was rejected. Decide whether this order
                    should still go ahead.
                  </Text>
                )}
                {button("release-for-fulfilment", true)}
              </>
            )}
            {hold === "cancellation" && (
              <>
                {request && (
                  <Text>
                    Retailer requested cancellation{" "}
                    {orderDate(request.createdAt)} while the order was at “
                    {stageLabels[request.fulfilmentStage]}
                    ”.
                  </Text>
                )}
                {admin && (
                  <View className={actionsLayout}>
                    {button("approve-cancellation", true)}
                    {button("reject-cancellation")}
                  </View>
                )}
              </>
            )}
          </View>
        ))}
      {admin && admin.allowedActions.length > 0 && (
        <View className={actionsLayout}>
          {next && button(next, true)}
          {button("correct-fulfilment")}
          {button("cancel")}
        </View>
      )}
    </Card>
  );
}
