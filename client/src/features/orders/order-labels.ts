import type {
  FulfilmentStage,
  OrderHold,
  OrderListItem,
} from "@sales-app/shared";

export const stageLabels = {
  not_started: "Not started",
  preparing: "Preparing",
  ready_for_dispatch: "Ready for dispatch",
  dispatched: "Dispatched",
  delivered: "Delivered",
} satisfies Record<FulfilmentStage, string>;

export const holdLabels = {
  cancellation: "Cancellation request",
  order_review: "Order review",
  visit_review: "Visit review",
} satisfies Record<OrderHold, string>;

// The Visit decision stands even when an Admin later releases the Order.
export function rejectedVisitOrderOutcome(
  order: Pick<OrderListItem, "activeHolds" | "cancelledAt">,
) {
  if (order.cancelledAt) return "The linked order was cancelled.";
  if (order.activeHolds.includes("order_review"))
    return "The order is on hold for a separate Admin decision.";
  return order.activeHolds.includes("cancellation")
    ? "Order review released. The cancellation hold remains."
    : "The order was released for fulfilment.";
}

export const paymentLabels = {
  unpaid: "Unpaid",
  partially_paid: "Partially paid",
  paid: "Paid",
} satisfies Record<OrderListItem["paymentStatus"], string>;

export const refundLabels = {
  due: "Refund due",
  partially_refunded: "Partially refunded",
  refunded: "Refunded",
  not_required: "No refund required",
} satisfies Record<NonNullable<OrderListItem["refundStatus"]>, string>;

export const intakeLabels = {
  phone: "Phone",
  in_person: "In person",
} satisfies Record<OrderListItem["intakeMethod"], string>;

export const orderReference = (id: string) =>
  "#" + id.slice(0, 8).toUpperCase();

const timestamp = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
export const orderDate = (time: string) => timestamp.format(new Date(time));
