import type { OrderSummary } from "@sales-app/shared";
import { formatCurrency } from "../../lib/format";
import { paymentLabels, refundLabels, stageLabels } from "./order-labels";

// A paper copy can travel across time zones. Keep the deadline unambiguous.
const timestamp = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Kolkata",
});
export const summaryDate = (time: string) =>
  timestamp.format(new Date(time)) + "\u00A0IST";

const requestLabels = {
  pending: "Pending review · fulfilment paused",
  approved: "Approved",
  rejected: "Rejected",
  superseded: "Closed · order cancelled separately",
};

// The screen and printout present the same server decisions and INR strings.
export function summaryStatus(order: OrderSummary) {
  const rows: [string, string][] = [];
  if (order.cancelledAt)
    rows.push(["Cancelled", summaryDate(order.cancelledAt)]);
  rows.push([
    order.cancelledAt ? "Fulfilment at cancellation" : "Fulfilment",
    stageLabels[order.fulfilmentStage],
  ]);
  if (order.cancellationRequest)
    rows.push([
      "Cancellation request",
      requestLabels[order.cancellationRequest],
    ]);
  if (!order.cancelledAt && order.cancellationRequest !== "pending") {
    const deadline = summaryDate(order.cancellationWindowExpiresAt);
    rows.push([
      "Retailer cancellation",
      order.cancellationAction === "cancel"
        ? "Before preparation, by " + deadline
        : order.cancellationAction === "request"
          ? "Request before dispatch, by " + deadline
          : "Unavailable",
    ]);
  }
  rows.push(
    ["Payment", paymentLabels[order.paymentStatus]],
    ["Collected", formatCurrency(order.paidAmount)],
    ["Outstanding", formatCurrency(order.outstandingAmount)],
  );
  if (order.refundStatus)
    rows.push(
      ["Refund", refundLabels[order.refundStatus]],
      ["Refunded", formatCurrency(order.refundedAmount)],
      ["Due back", formatCurrency(order.refundDue)],
    );
  return rows;
}
