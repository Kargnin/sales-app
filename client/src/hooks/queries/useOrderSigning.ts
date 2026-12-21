import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  canShareOrder,
  orderSignatureStatusSchema,
  orderSigningLinkSchema,
  requestOrderSignatureBodySchema,
  type OrderDetail,
} from "@sales-app/shared";
import { apiClient, ApiError } from "../../lib/apiClient";
import { useAuthStore } from "../../stores/authStore";
import { useCommand } from "../useCommand";
import { usePrivateKey } from "../usePrivateKey";

// Detail is already scoped to the active Tenant. Recheck the Creator separately
// from the tracking link, which may have expired or never been available.
export function useSigningOwner(order: OrderDetail) {
  const user = useAuthStore((s) => (s.status === "signedIn" ? s.user : null));
  if (!user) return;
  const { id, tenantId, role } = user;
  if (
    canShareOrder(
      { sub: id, tenantId, role },
      { tenantId, createdByUserId: order.createdByUserId },
      "orders:request-signature",
    )
  )
    return [tenantId, id, order.id].join("/");
}

export function useSignatureStatus(id: string, disabled: boolean) {
  const key = usePrivateKey("signing");
  return useQuery({
    queryKey: [...key, id],
    enabled: !disabled,
    gcTime: 0,
    staleTime: Infinity,
    refetchOnMount: "always",
    refetchOnReconnect: false,
    queryFn: ({ signal }) =>
      apiClient(
        `/api/orders/${id}/signing`,
        orderSignatureStatusSchema.refine((result) => result.orderId === id),
        { signal },
      ),
  });
}

export const recipientSchema = requestOrderSignatureBodySchema.omit({
  submissionId: true,
});

// Neither the email nor the bearer link belongs in a query or mutation cache.
export function useSigningLink(id: string, disabled: boolean) {
  const submit = useCommand(usePrivateKey("signing"));
  const [url, setUrl] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [blocked, setBlocked] = useState(false);

  async function getLink(body?: { recipientEmail: string }) {
    if (disabled || busy || blocked) return;
    const endpoint = `/api/orders/${id}/signing`;
    const schema = orderSigningLinkSchema.refine(
      (result) => result.orderId === id,
    );
    setBusy(true);
    setError(undefined);
    try {
      const result = body
        ? await submit(endpoint, schema, { method: "POST", body })
        : await apiClient(endpoint + "/link", schema);
      setUrl(result.signingUrl);
    } catch (cause) {
      if (
        cause instanceof ApiError &&
        [403, 404, 409, 422].includes(cause.status)
      ) {
        setBlocked(true);
        setError(
          cause.status === 422
            ? "A name on this order can’t be printed in the signing document."
            : cause.status === 409
              ? "The signing request changed or already exists. Check its status."
              : "You no longer have access to signing for this order.",
        );
      } else {
        setError(
          body
            ? "Couldn’t confirm the request. Retry with the same email."
            : "Couldn’t get the signing link. Try again.",
        );
      }
    } finally {
      setBusy(false);
    }
  }

  return { url, busy, blocked, error, getLink };
}
