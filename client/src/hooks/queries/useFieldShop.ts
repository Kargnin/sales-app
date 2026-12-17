import { useEffect } from "react";
import { useIsFocused } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  isAvailableShop,
  shopSchema,
  shopSubmissionSchema,
  type Shop,
  type ShopSubmission,
  type UpdateShopInput,
} from "@sales-app/shared";
import { apiClient, ApiError } from "../../lib/apiClient";
import { useCommand } from "../useCommand";
import { usePrivateKey } from "../usePrivateKey";
import { useOnline } from "../useOnline";

type Correction =
  | { action: "edit"; body: UpdateShopInput }
  | { action: "resubmit"; body: { expectedVersion: number } };

export function useFieldShop(id: string, submission: boolean) {
  const focused = useIsFocused();
  const online = useOnline();
  const client = useQueryClient();
  const resource = submission ? "shop-submissions" : "shops";
  const key = usePrivateKey(resource);
  const [tenantId, userId] = key;
  const submit = useCommand(key);
  const endpoint = submission ? "/api/shops/submissions" : "/api/shops";
  const ownShop = (shop: Shop) =>
    shop.id === id &&
    shop.tenantId === tenantId &&
    shop.registeredByUserId === userId;
  const schema = submission
    ? shopSubmissionSchema.refine(ownShop)
    : shopSchema.refine(
        (shop) =>
          shop.id === id && shop.tenantId === tenantId && isAvailableShop(shop),
      );
  const detail = useQuery<Shop | ShopSubmission>({
    queryKey: [...key, id],
    enabled: focused && online && !!tenantId && !!userId,
    staleTime: 0,
    queryFn: ({ signal }) => apiClient(`${endpoint}/${id}`, schema, { signal }),
  });
  const change = useMutation({
    mutationFn: ({ action, body }: Correction) => {
      const path = `/api/shops/${id}`;
      const receipt = shopSchema.refine(ownShop);
      return action === "edit"
        ? submit(path, receipt, { method: "PATCH", body })
        : submit(`${path}/resubmit`, receipt, { method: "POST", body });
    },
    onSettled: (updated, error, { body }) => {
      if (updated) {
        // The command returns a Shop. Only an adjacent edit can retain the
        // previous private reason. A replay may already reflect a new review.
        client.setQueryData<ShopSubmission>([...key, id], (previous) => {
          if (!previous || previous.version >= updated.version) return previous;
          const rejectionReason =
            updated.approvalStatus === "rejected" &&
            updated.version === body.expectedVersion + 1
              ? previous.rejectionReason
              : null;
          return shopSubmissionSchema.safeParse({ ...updated, rejectionReason })
            .data;
        });
      } else if (!(error instanceof ApiError && error.status === 409)) return;
      void client.invalidateQueries({ queryKey: key });
    },
  });
  const denied = [detail.error, change.error].some(
    (error) => error instanceof ApiError && [403, 404].includes(error.status),
  );
  useEffect(() => {
    if (!denied) return;
    // An archived shop can be cached in both directories. Discard affected
    // pages with their server counts and cursors, keeping unrelated pages.
    for (const directory of ["shops", "shop-submissions"]) {
      const entries = client.getQueriesData<Shop | { shops: Shop[] }>({
        queryKey: [tenantId, userId, directory],
      });
      for (const [queryKey, data] of entries) {
        if (
          queryKey[3] === id ||
          (data && "shops" in data && data.shops.some((shop) => shop.id === id))
        )
          client.removeQueries({ queryKey, exact: true });
      }
    }
  }, [client, denied, tenantId, userId, id]);
  const conflict =
    change.error instanceof ApiError && change.error.status === 409;
  return { detail, change, conflict, denied, online, focused };
}
