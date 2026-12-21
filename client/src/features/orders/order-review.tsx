import { ScrollView, View } from "react-native";
import type { FieldVisit, OrderDraft, OrderPreview } from "@sales-app/shared";
import { Card } from "../../components/ui/card";
import { Text } from "../../components/ui/text";
import { Button } from "../../components/ui/button";
import { formatCurrency, formatTimestamp } from "../../lib/format";
import { sessionLabels } from "../visits/visit-labels";
import { Quantity } from "./order-selection";

export function OrderIntake({
  method,
  visit,
}: {
  method: OrderDraft["intakeMethod"];
  visit?: FieldVisit;
}) {
  if (!visit)
    return (
      <Text>{method === "phone" ? "Phone" : "In person"} · Direct order</Text>
    );
  return (
    <>
      <Text>In person · Visit started {formatTimestamp(visit.startedAt)}</Text>
      {visit.sessionStatus !== "active" ? (
        <Text role="status">
          {sessionLabels[visit.sessionStatus]} · A late order stays on hold for
          Admin review. The visit stays closed.
        </Text>
      ) : visit.reviewStatus === "review_required" ? (
        <Text role="status">
          The order will be on hold for Admin review of this visit.
        </Text>
      ) : (
        <Text>
          Finish by {formatTimestamp(visit.expiresAt)} to avoid a late visit
          review.
        </Text>
      )}
    </>
  );
}

export function OrderReview({
  creator,
  field,
  visit,
  order,
  changed,
  selection,
  items,
  busy,
  online,
  error,
  onChange,
  onEdit,
  onRecheck,
  onSubmit,
}: {
  creator: string;
  field: boolean;
  visit?: FieldVisit;
  order: OrderPreview;
  changed: boolean;
  selection: OrderDraft["items"];
  items: OrderDraft["items"];
  busy: boolean;
  online: boolean;
  error?: string;
  onChange: (id: string, value: number) => void;
  onEdit: () => void;
  onRecheck: (draft: OrderDraft) => void;
  onSubmit: () => void;
}) {
  const priced = selection === items;
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 16, gap: 16 }}
    >
      <Card className="gap-1 p-4">
        <Text variant="heading-sm" color="midnight">
          {order.shopName}
        </Text>
        <Text>Creator · {creator}</Text>
        <OrderIntake method={order.intakeMethod} visit={visit} />
      </Card>
      {changed && priced && (
        <Text
          role="alert"
          className="p-3 rounded-10 bg-mascot-peach"
          color="midnight"
        >
          A product changed. Check the updated prices and total before
          confirming.
        </Text>
      )}
      <Card className="gap-3 p-4">
        <View className="flex-row flex-wrap justify-between items-center gap-2">
          <Text variant="heading-sm" role="heading">
            Order items
          </Text>
          <Button
            variant="secondary"
            className="px-4"
            disabled={busy}
            onPress={onEdit}
          >
            Edit products
          </Button>
        </View>
        {order.items.map((line) => (
          <View
            key={line.productId}
            className="gap-2 pt-3 border-t border-stone-border"
          >
            <View className="flex-row items-start gap-3 justify-between flex-wrap">
              <Text
                className="min-w-28 flex-1"
                variant="label-medium"
                color="midnight"
              >
                {line.productNameSnapshot}
              </Text>
              {priced && (
                <Text variant="label-medium">
                  {formatCurrency(line.subtotal)}
                </Text>
              )}
            </View>
            <View className="flex-row items-center gap-2 justify-between flex-wrap">
              <Text>{formatCurrency(line.unitSellingPrice)} each</Text>
              <Quantity
                name={line.productNameSnapshot}
                disabled={busy}
                value={
                  items.find((i) => i.productId === line.productId)?.quantity ??
                  0
                }
                onChange={(qty) => onChange(line.productId, qty)}
              />
            </View>
          </View>
        ))}
        {priced ? (
          <View className="flex-row items-center justify-between flex-wrap gap-2 pt-4 border-t border-stone-border">
            <Text variant="heading-sm">Total</Text>
            <Text variant="heading" color="midnight">
              {formatCurrency(order.totalAmount)}
            </Text>
          </View>
        ) : (
          <Text role="status">
            Recheck the total after editing. Zero removes a product.
          </Text>
        )}
      </Card>
      <Text>
        Once submitted, the shop, creator, intake method, items and prices are
        final.{" "}
        {field
          ? "For corrections, ask the Admin to cancel before dispatch and place a new order."
          : "To correct an order, cancel it before dispatch and place a new one."}
      </Text>
      {error && <Text role="alert">{error}</Text>}
      {!online && (
        <Text role="alert">Reconnect to review or submit this order.</Text>
      )}
      <Button
        loading={busy}
        disabled={!online || !items.length}
        onPress={
          priced
            ? onSubmit
            : () =>
                onRecheck({
                  shopId: order.shopId,
                  intakeMethod: order.intakeMethod,
                  items,
                })
        }
      >
        {!priced
          ? "Recheck total"
          : changed
            ? "Confirm updated order"
            : visit
              ? "Place order and finish visit"
              : "Place order"}
      </Button>
    </ScrollView>
  );
}
