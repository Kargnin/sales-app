import { useState, type ReactNode } from "react";
import { View } from "react-native";
import {
  correctPaymentBodySchema,
  createPaymentBodySchema,
  PaymentMethod,
  type AdminOrderDetail,
} from "@sales-app/shared";
import { FormInput } from "../../components/shared/FormInput";
import { Button } from "../../components/ui/button";
import { Text } from "../../components/ui/text";
import type { LedgerDecision } from "../../hooks/queries/useOrderTransition";
import { formatCurrency } from "../../lib/format";
import {
  ledgerAmount,
  ledgerLimit,
  methodLabels,
  type LedgerChoice,
} from "./ledger";
import { ActionDialog } from "../../components/shared/ActionDialog";
import { orderDate } from "./order-labels";

const titles = {
  payment: "Record payment",
  refund: "Record refund",
  correction: "Correct payment",
};

const reasonSchema = correctPaymentBodySchema.shape.reason;
const { reference: referenceSchema, notes: notesSchema } =
  createPaymentBodySchema.shape;

export function LedgerForm({
  order,
  choice,
  pending,
  disabled,
  feedback,
  unconfirmed,
  onClose,
  onSubmit,
}: {
  order: AdminOrderDetail;
  choice: LedgerChoice;
  pending: boolean;
  disabled: boolean;
  feedback: ReactNode;
  unconfirmed: boolean;
  onClose: () => void;
  onSubmit: (decision: LedgerDecision) => void;
}) {
  const { action } = choice;
  const payment = choice.action === "correction" ? choice.payment : null;
  const refund = action === "refund";
  const limit = ledgerLimit(order, choice);
  const [value, setValue] = useState(payment ? payment.effectiveAmount : limit);
  const [method, setMethod] = useState<PaymentMethod>();
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [reason, setReason] = useState("");

  const amount = ledgerAmount(value, limit, !!payment);
  const valid =
    amount &&
    (payment
      ? amount !== payment.effectiveAmount &&
        reasonSchema.safeParse(reason).success
      : !!method);

  const locked = pending || unconfirmed;

  function submit() {
    if (disabled || pending || !valid || !amount) return;
    const expectedVersion = order.version;
    if (payment) {
      onSubmit({
        action: "correction",
        expectedVersion,
        paymentId: payment.id,
        effectiveAmount: amount,
        reason,
      });
    } else if (method) {
      const details = {
        expectedVersion,
        ...(reference.trim() && { reference }),
        ...(notes.trim() && { notes }),
      };
      onSubmit(
        refund
          ? { ...details, action: "refund", amount, refundMethod: method }
          : {
              ...details,
              action: "payment",
              amountPaid: amount,
              paymentMethod: method,
            },
      );
    }
  }

  return (
    <ActionDialog hasInput pending={pending} onClose={onClose}>
      <Text role="heading" variant="heading" color="midnight">
        {titles[action]}
      </Text>
      <Text variant="label-medium">
        {order.shopName} · Order total {formatCurrency(order.totalAmount)}
      </Text>
      {payment ? (
        <View className="gap-1">
          <Text>
            {methodLabels[payment.paymentMethod]} ·{" "}
            {orderDate(payment.paymentDate)} · {payment.recordedByName}
          </Text>
          <Text variant="label-medium" color="midnight">
            Original {formatCurrency(payment.amountPaid)} · Effective{" "}
            {formatCurrency(payment.effectiveAmount)}
          </Text>
          <Text>
            Fix the recorded amount only. This moves no money and keeps the
            original entry. Enter zero if nothing was collected.
          </Text>
          <Text>Maximum · {formatCurrency(limit)}</Text>
        </View>
      ) : (
        <>
          <Text>
            {refund
              ? "Record only money already returned. Refunds are final and lock payment corrections."
              : "Record only money already collected."}
          </Text>
          <View className="flex-row flex-wrap gap-2 items-center justify-between">
            <Text variant="label-medium" color="midnight">
              {refund ? "Due back" : "Outstanding"} · {formatCurrency(limit)}
            </Text>
            <Button
              variant="secondary"
              className="px-4"
              disabled={locked}
              onPress={() => setValue(limit)}
            >
              {refund ? "Refund in full" : "Paid in full"}
            </Button>
          </View>
        </>
      )}
      <FormInput
        label={payment ? "Corrected amount (INR)" : "Amount (INR)"}
        required
        keyboardType="decimal-pad"
        value={value}
        editable={!locked}
        onChangeText={setValue}
        error={
          !amount
            ? `Enter ${payment ? "₹0.00" : "₹0.01"} to ${formatCurrency(limit)} with up to two decimal places.`
            : undefined
        }
      />
      {payment ? (
        <FormInput
          label="Reason"
          required
          multiline
          value={reason}
          editable={!locked}
          maxLength={reasonSchema.maxLength ?? undefined}
          onChangeText={setReason}
        />
      ) : (
        <>
          <View className="gap-2">
            <Text variant="label-medium">Method</Text>
            <View
              role="radiogroup"
              accessibilityLabel="Method"
              className="flex-row flex-wrap gap-2"
            >
              {Object.values(PaymentMethod).map((option) => (
                <Button
                  key={option}
                  role="radio"
                  accessibilityState={{
                    checked: option === method,
                    disabled: locked,
                  }}
                  disabled={locked}
                  variant={option === method ? "primary" : "secondary"}
                  className="grow px-3"
                  onPress={() => setMethod(option)}
                >
                  {methodLabels[option]}
                </Button>
              ))}
            </View>
          </View>
          <FormInput
            label="Reference (optional)"
            value={reference}
            editable={!locked}
            maxLength={referenceSchema.unwrap().maxLength ?? undefined}
            onChangeText={setReference}
          />
          <FormInput
            label="Notes (optional)"
            value={notes}
            editable={!locked}
            maxLength={notesSchema.unwrap().maxLength ?? undefined}
            onChangeText={setNotes}
          />
        </>
      )}
      {feedback}
      <View className="flex-row flex-wrap gap-2 justify-end">
        <Button
          variant="secondary"
          className="grow px-3"
          disabled={pending}
          onPress={onClose}
        >
          Go back
        </Button>
        <Button
          className="grow px-3"
          loading={pending}
          disabled={disabled || !valid}
          onPress={submit}
        >
          {payment
            ? "Save correction"
            : refund
              ? "Save refund"
              : "Save payment"}
        </Button>
      </View>
    </ActionDialog>
  );
}
