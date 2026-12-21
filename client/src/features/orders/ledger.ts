import {
  createPaymentBodySchema,
  type AdminOrderDetail,
  type OrderDetail,
  type PaymentMethod,
} from "@sales-app/shared";

export type LedgerChoice =
  | { action: "payment" }
  | { action: "refund" }
  | { action: "correction"; payment: AdminOrderDetail["payments"][number] };

export const methodLabels = {
  cash: "Cash",
  upi: "UPI",
  bank_transfer: "Bank transfer",
} satisfies Record<PaymentMethod, string>;

const paise = (amount: string) => BigInt(amount.replace(".", ""));

export function ledgerLimit(order: OrderDetail, choice: LedgerChoice) {
  if (choice.action === "payment") return order.outstandingAmount;
  if (choice.action === "refund") return order.refundDue;
  // A cancelled order has zero collectible balance. Corrections still use
  // the total less all other effective payments, until the first refund.
  const limit =
    paise(order.totalAmount) -
    paise(order.paidAmount) +
    paise(choice.payment.effectiveAmount);
  const digits = String(limit).padStart(3, "0");
  return digits.slice(0, -2) + "." + digits.slice(-2);
}

export function ledgerAmount(
  value: string,
  limit: string,
  correction: boolean,
) {
  if (correction && /^0(?:\.0{1,2})?$/.test(value)) return "0.00";
  const parsed = createPaymentBodySchema.shape.amountPaid.safeParse(value);
  if (parsed.success && paise(parsed.data) <= paise(limit)) return parsed.data;
}
