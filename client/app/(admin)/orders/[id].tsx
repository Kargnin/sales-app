import { useEffect, useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  entityIdSchema,
  type OrderTransitionAction,
  type OrderListItem,
} from "@sales-app/shared";
import { useAdminLayout } from "../../../src/components/layout/use-admin-layout";
import { PageHeader } from "../../../src/components/layout/page-header";
import { TabScreen } from "../../../src/components/layout/TabScreen";
import { LoadError } from "../../../src/components/shared/LoadError";
import { Button } from "../../../src/components/ui/button";
import { Text } from "../../../src/components/ui/text";
import type { LedgerChoice } from "../../../src/features/orders/ledger";
import { LedgerForm } from "../../../src/features/orders/ledger-form";
import { OrderConfirmation } from "../../../src/features/orders/order-confirmation";
import { OrderFulfilment } from "../../../src/features/orders/order-fulfilment";
import {
  OrderHistory,
  OrderItems,
  OrderLedger,
} from "../../../src/features/orders/order-history";
import {
  orderReference,
  paymentLabels,
  refundLabels,
} from "../../../src/features/orders/order-labels";
import { OrderSummaryActions } from "../../../src/features/orders/order-summary-actions";
import { OrderSigning } from "../../../src/features/orders/order-signing";
import { useOrder } from "../../../src/hooks/queries/useOrders";
import { useOrderTransition } from "../../../src/hooks/queries/useOrderTransition";
import { useOnline } from "../../../src/hooks/useOnline";
import { usePrivateKey } from "../../../src/hooks/usePrivateKey";
import { ApiError } from "../../../src/lib/apiClient";
import { UnconfirmedCommandError } from "../../../src/lib/http";
import { formatCurrency } from "../../../src/lib/format";

function back() {
  if (router.canGoBack()) router.back();
  else router.replace("/(admin)/orders");
}

function Unavailable() {
  return (
    <TabScreen header={<PageHeader title="Order details" onBack={back} />}>
      <Text role="alert" className="self-center p-4">
        This order is unavailable.
      </Text>
    </TabScreen>
  );
}

export default function OrderDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  if (!entityIdSchema.safeParse(id).success) return <Unavailable />;
  return <Details key={id} id={id} />;
}

const feedback = {
  "start-preparing": "Preparation started.",
  "ready-for-dispatch": "Order ready for dispatch.",
  dispatch: "Dispatch recorded.",
  deliver: "Delivery recorded.",
  "correct-fulfilment":
    "Fulfilment corrected. The earlier entry remains in order history.",
  "release-for-fulfilment": "Order review hold released.",
  "approve-cancellation": "Request approved. Order cancelled.",
  "reject-cancellation": "Request rejected. Cancellation hold released.",
  cancel: "Order cancelled.",
  payment: "Payment recorded.",
  refund: "Refund recorded.",
  correction: "Payment corrected. No money moved.",
};

function ledgerFeedback(
  receipt: Pick<
    OrderListItem,
    | "paymentStatus"
    | "paidAmount"
    | "refundStatus"
    | "refundDue"
    | "outstandingAmount"
  >,
) {
  const progress = receipt.refundStatus
    ? `${refundLabels[receipt.refundStatus]} · Due back ${formatCurrency(receipt.refundDue)}`
    : `Outstanding ${formatCurrency(receipt.outstandingAmount)}`;
  return ` ${paymentLabels[receipt.paymentStatus]} · Collected ${formatCurrency(receipt.paidAmount)} · ${progress}`;
}

type Choice = { version: number } & (
  { action: OrderTransitionAction } | { ledger: LedgerChoice }
);

function Details({ id }: { id: string }) {
  const wide = useAdminLayout().contentWidth >= 768;
  const online = useOnline();
  const client = useQueryClient();
  const [tenantId, userId] = usePrivateKey("orders");
  const { data: order, isFetching, isPending, error, refetch } = useOrder(id);
  const change = useOrderTransition(id, order?.version);
  const [choice, setChoice] = useState<Choice | null>(null);

  const denied = [error, change.error].some(
    (cause) => cause instanceof ApiError && [403, 404].includes(cause.status),
  );
  useEffect(() => {
    if (denied)
      client.removeQueries({ queryKey: [tenantId, userId, "orders", id] });
  }, [client, denied, id, tenantId, userId]);
  if (denied) return <Unavailable />;

  const conflict =
    change.error instanceof ApiError && change.error.status === 409;
  const unconfirmed = change.error instanceof UnconfirmedCommandError;
  const changed =
    choice && choice.version !== order?.version && !change.isPending;
  // A receipt does not include new permissions. Suppress the old controls
  // if the follow-up read fails or is still in flight.
  const stale =
    (change.isSuccess || conflict) &&
    change.variables?.expectedVersion === order?.version;
  const disabled =
    !online || isFetching || !!error || change.isPending || stale;
  const dialog = {
    pending: change.isPending,
    disabled,
    unconfirmed,
    feedback: (
      <>
        {change.error && !(unconfirmed && (error || !online)) && (
          <Text selectable role="alert">
            {unconfirmed && isFetching
              ? "Couldn’t confirm the result. Check the latest order before trying again."
              : change.error.message}
          </Text>
        )}
        {!online ? (
          <Text role="alert">
            {unconfirmed
              ? "Couldn’t confirm the result. Reconnect to check the order without submitting again."
              : "Reconnect to check the order."}
          </Text>
        ) : error ? (
          <>
            <Text role="alert">
              {unconfirmed
                ? "Couldn’t confirm the result. Refresh the order to check without submitting again."
                : "Couldn’t refresh the order. Check it without submitting again."}
            </Text>
            <Button
              variant="secondary"
              onPress={() => void refetch()}
              loading={isFetching}
            >
              Refresh order
            </Button>
          </>
        ) : isFetching && !change.isPending ? (
          <Text role="status">Checking the latest order…</Text>
        ) : null}
      </>
    ),
    onClose: () => setChoice(null),
    onSubmit: (decision: Parameters<typeof change.mutate>[0]) =>
      change.mutate(decision, { onSuccess: () => setChoice(null) }),
  };
  const ledger = order && (
    <OrderLedger
      order={order}
      disabled={disabled}
      onChoose={(ledger) => {
        change.reset();
        setChoice({ ledger, version: order.version });
      }}
    />
  );

  return (
    <TabScreen
      keyboardShouldPersistTaps="handled"
      key={
        change.isSuccess
          ? change.data.submissionId
          : conflict || changed
            ? "conflict"
            : "detail"
      }
      header={
        <PageHeader
          title={"Order " + orderReference(id)}
          onBack={back}
          refreshing={isFetching || change.isPending}
          onRefresh={online ? () => void refetch() : undefined}
        />
      }
      contentClassName="w-full max-w-4xl self-center p-4 gap-4"
    >
      {!online && (
        <Text role="alert">
          You’re offline. Reconnect to update this order.
        </Text>
      )}
      {change.isSuccess && (
        <Text
          role="status"
          accessibilityLiveRegion="polite"
          variant="label-medium"
          color="midnight"
        >
          {order && order.version > change.data.version ? (
            "Your action was recorded. The order has since changed."
          ) : (
            <>
              {feedback[change.variables.action]}
              {("payment" in change.data ||
                "correction" in change.data ||
                "refund" in change.data) &&
                ledgerFeedback(change.data)}
            </>
          )}
        </Text>
      )}
      {unconfirmed && (changed || !choice) ? (
        <Text role="alert">
          Couldn’t confirm the result. Check the order history and balance
          before recording another action.
        </Text>
      ) : (
        (conflict || changed) && (
          <Text role="alert">
            The order changed. Review the latest details before deciding again.
          </Text>
        )
      )}
      {online && (error || (stale && !isFetching)) && (
        <LoadError
          message={
            order && !stale
              ? "Couldn’t refresh. Showing saved order details."
              : "Couldn’t load the latest order details."
          }
          onRetry={refetch}
          retrying={isFetching}
        />
      )}
      {online && (isPending || (stale && isFetching && !error)) && (
        <View
          accessible
          accessibilityLabel="Loading order details"
          className="gap-3"
        >
          <View className="rounded-10 bg-stone-border h-48" />
          <View className="rounded-10 bg-stone-border h-32" />
        </View>
      )}
      {order && !stale && (
        <>
          <OrderFulfilment
            order={order}
            disabled={disabled}
            onChoose={(action) => {
              change.reset();
              setChoice({ action, version: order.version });
            }}
          />
          <View className={wide ? "flex-row gap-4" : "gap-4"}>
            <View className={wide ? "flex-1 gap-4" : "gap-4"}>
              <OrderItems
                order={order}
                onNew={() =>
                  router.push({
                    pathname: "/(admin)/orders/new",
                    params: { shopId: order.shopId },
                  })
                }
              />
              {!wide && ledger}
              <OrderSummaryActions order={order} disabled={disabled} />
              <OrderSigning order={order} disabled={disabled} />
              <OrderHistory order={order} />
            </View>
            {wide && <View className="flex-1 gap-4">{ledger}</View>}
          </View>
          {choice &&
            !changed &&
            !conflict &&
            ("ledger" in choice ? (
              <LedgerForm {...dialog} order={order} choice={choice.ledger} />
            ) : (
              <OrderConfirmation
                {...dialog}
                order={order}
                action={choice.action}
              />
            ))}
        </>
      )}
    </TabScreen>
  );
}
