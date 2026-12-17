import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import {
  orderTransitionReceiptSchema,
  orderTransitionSchemas,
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

export function useOrderTransition(id: string) {
  const key = usePrivateKey("orders");
  const client = useQueryClient();
  const submit = useCommand(key);

  return useMutation({
    mutationFn: ({ action, ...input }: OrderDecision) => {
      const schema: z.AnyZodObject = orderTransitionSchemas[action];
      return submit(
        `/api/orders/${id}/${action}`,
        orderTransitionReceiptSchema.refine((order) => order.id === id),
        {
          method: "POST",
          body: schema.omit({ submissionId: true }).parse(input),
        },
      );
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
