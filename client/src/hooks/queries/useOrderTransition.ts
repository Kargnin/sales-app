import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import {
  correctPaymentBodySchema,
  createPaymentBodySchema,
  createRefundSchema,
  orderTransitionReceiptSchema,
  orderTransitionSchemas,
  paymentCorrectionReceiptSchema,
  paymentReceiptSchema,
  refundReceiptSchema,
  type CorrectPaymentInput,
  type CreatePaymentBodyInput,
  type CreateRefundInput,
  type OrderTransitionAction,
  type OrderTransitionCommand,
} from "@sales-app/shared";
import { ApiError } from "../../lib/apiClient";
import { useCommand } from "../useCommand";
import { usePrivateKey } from "../usePrivateKey";

export type OrderDecision = {
  [K in OrderTransitionAction]: Omit<
    Extract<OrderTransitionCommand, { action: K }>,
    "submissionId"
  >;
}[OrderTransitionAction];

export type LedgerDecision =
  | ({ action: "payment"; expectedVersion: number } & Omit<
      CreatePaymentBodyInput,
      "submissionId"
    >)
  | ({ action: "refund" } & Omit<CreateRefundInput, "submissionId">)
  | ({ action: "correction" } & Omit<CorrectPaymentInput, "submissionId">);

export function useOrderTransition(id: string, version: number | undefined) {
  // Equal instalments can be separate payments. Reuse a lost request only
  // while the Admin is reviewing the same version of this order.
  const key = usePrivateKey(`orders/${id}/${version}`);
  const client = useQueryClient();
  const submit = useCommand(key);

  function post<Receipt extends { id: string }>(
    path: string,
    receipt: z.ZodType<Receipt>,
    schema: z.AnyZodObject,
    input: object,
  ) {
    return submit(
      `/api/orders/${id}/${path}`,
      receipt.refine((order) => order.id === id),
      {
        method: "POST",
        body: schema.omit({ submissionId: true }).parse(input),
      },
    );
  }

  return useMutation({
    mutationFn: async (decision: OrderDecision | LedgerDecision) => {
      const { action, ...input } = decision;
      switch (action) {
        case "payment": {
          // Send the exact amount reviewed, even for a full payment.
          // The server checks it against the live balance in the transaction.
          const { expectedVersion, ...payment } = input;
          return post(
            "payments",
            paymentReceiptSchema,
            createPaymentBodySchema,
            payment,
          );
        }
        case "refund":
          return post(
            "refunds",
            refundReceiptSchema,
            createRefundSchema,
            input,
          );
        case "correction": {
          const { action, paymentId, ...correction } = decision;
          return post(
            `payments/${paymentId}/corrections`,
            paymentCorrectionReceiptSchema,
            correctPaymentBodySchema,
            correction,
          );
        }
        default:
          return post(
            action,
            orderTransitionReceiptSchema,
            orderTransitionSchemas[action],
            input,
          );
      }
    },
    onSettled: (_, error) => {
      if (error instanceof ApiError && error.status !== 409) return;
      // A transition receipt omits both history and allowed actions. Get the
      // latest detail even on a lost response and never replay a command.
      for (const resource of ["orders", "notifications", "dashboard"]) {
        void client.invalidateQueries({ queryKey: [key[0], key[1], resource] });
      }
    },
  });
}
