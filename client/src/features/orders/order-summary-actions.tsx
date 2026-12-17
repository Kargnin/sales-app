import { useState } from "react";
import { Modal, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { OrderDetail, OrderSummary } from "@sales-app/shared";
import { ModalStatusBar } from "../../components/layout/modal-status-bar";
import { LoadError } from "../../components/shared/LoadError";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { Text } from "../../components/ui/text";
import { useOrderSummary } from "../../hooks/queries/useOrders";
import { useOnline } from "../../hooks/useOnline";
import { ApiError } from "../../lib/apiClient";
import { canShareOrderStatusLink } from "../../lib/constants";
import { formatCurrency } from "../../lib/format";
import { orderReference } from "./order-labels";
import { summaryDate, summaryStatus } from "./order-summary";
import { PrintOrderSummary } from "./print-order-summary";
import { ShareLink } from "../../components/shared/ShareLink";

export function OrderSummaryActions({
  order,
  disabled,
}: {
  order: Pick<OrderDetail, "id" | "shareUrl">;
  disabled: boolean;
}) {
  const [preview, setPreview] = useState(false);
  return (
    <Card className="gap-3">
      <Text variant="heading-sm" color="charcoal" role="heading">
        Order Summary
      </Text>
      <Button
        variant="secondary"
        disabled={disabled}
        onPress={() => setPreview(true)}
      >
        Preview and print
      </Button>
      {order.shareUrl && canShareOrderStatusLink() ? (
        <>
          <Text>
            Share only with this retailer. Anyone with the status link can view
            the order and may be able to cancel it.
          </Text>
          <ShareLink kind="status" url={order.shareUrl} disabled={disabled} />
        </>
      ) : (
        <Text>
          The status link is unavailable. You can still print the summary.
        </Text>
      )}
      {preview && (
        <Preview
          id={order.id}
          disabled={disabled}
          onClose={() => setPreview(false)}
        />
      )}
    </Card>
  );
}

function Preview({
  id,
  disabled,
  onClose,
}: {
  id: string;
  disabled: boolean;
  onClose: () => void;
}) {
  const { top, bottom } = useSafeAreaInsets();
  const online = useOnline();
  const { data, isFetching, error, refetch } = useOrderSummary(id);
  const denied = error instanceof ApiError && [403, 404].includes(error.status);
  return (
    <Modal
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <View
        className="flex-1 bg-canvas"
        style={{ paddingTop: top, paddingBottom: bottom }}
      >
        <View className="w-full max-w-2xl self-center px-4 py-3 flex-row flex-wrap items-center justify-between gap-2">
          <Button variant="secondary" className="px-4" onPress={onClose}>
            Close
          </Button>
          {data && !error && (
            <PrintOrderSummary
              order={data}
              disabled={!online || disabled || isFetching}
            />
          )}
        </View>
        <ScrollView contentInsetAdjustmentBehavior="automatic">
          <View className="w-full max-w-2xl self-center px-4 pb-6 gap-3">
            {denied ? (
              <Text role="alert">This Order Summary is unavailable.</Text>
            ) : !online ? (
              <Text role="alert">
                Reconnect to update and print the Order Summary.
              </Text>
            ) : error ? (
              <LoadError
                message="Couldn’t load the latest Order Summary."
                onRetry={refetch}
                retrying={isFetching}
              />
            ) : data && isFetching ? (
              <Text role="status">Refreshing Order Summary…</Text>
            ) : data && disabled ? (
              <Text role="status">
                Check the latest order details before printing.
              </Text>
            ) : null}
            {data && !error && <OrderSummaryPreview order={data} />}
            {online && !data && !error && (
              <View
                accessible
                accessibilityLabel="Loading Order Summary"
                className="rounded-10 bg-stone-border h-48"
              />
            )}
          </View>
        </ScrollView>
        <ModalStatusBar height={top} />
      </View>
    </Modal>
  );
}

export function OrderSummaryPreview({ order }: { order: OrderSummary }) {
  return (
    <Card className="gap-4">
      <View className="flex-row flex-wrap justify-between items-center gap-2">
        <Text variant="display" color="midnight" role="heading">
          Order Summary
        </Text>
        <Text variant="label-medium" color="midnight">
          {order.disclaimer}
        </Text>
      </View>
      <View className="flex-row flex-wrap gap-2 justify-between border-t border-midnight pt-3">
        <Text variant="label-medium" color="midnight">
          Order {orderReference(order.id)}
        </Text>
        <Text>Submitted {summaryDate(order.createdAt)}</Text>
      </View>
      <View className="flex-row flex-wrap gap-4 justify-between">
        <View className="gap-1">
          <Text variant="caption">Business</Text>
          <Text variant="label-medium" color="midnight">
            {order.businessName}
          </Text>
        </View>
        <View className="gap-1">
          <Text variant="caption">Shop</Text>
          <Text variant="label-medium" color="midnight">
            {order.shopName}
          </Text>
        </View>
      </View>
      {order.items.map((line) => (
        <View
          key={line.productNameSnapshot}
          className="border-t border-stone-border pt-3 gap-1"
        >
          <Text variant="label-medium" color="midnight">
            {line.productNameSnapshot}
          </Text>
          <View className="flex-row flex-wrap gap-2 justify-between">
            <Text>
              {line.quantity} × {formatCurrency(line.unitSellingPrice)}
            </Text>
            <Text variant="label-medium">{formatCurrency(line.subtotal)}</Text>
          </View>
        </View>
      ))}
      <View className="border-y border-midnight py-3 flex-row flex-wrap justify-between gap-2">
        <Text variant="heading-sm" color="midnight">
          Order total
        </Text>
        <Text variant="heading-sm" color="midnight">
          {formatCurrency(order.totalAmount)}
        </Text>
      </View>
      <View className="gap-2">
        {summaryStatus(order).map(([label, value]) => (
          <View
            key={label}
            className="flex-row flex-wrap justify-between gap-2"
          >
            <Text>{label}</Text>
            <Text variant="label-medium" color="midnight">
              {value}
            </Text>
          </View>
        ))}
      </View>
      <Text variant="caption">Last updated {summaryDate(order.updatedAt)}</Text>
    </Card>
  );
}
