import { useEffect } from "react";
import { useIsFocused } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  shopReviewSchema,
  shopSchema,
  shopTransitionSchemas,
  type Shop,
} from "@sales-app/shared";
import { apiClient, ApiError } from "../../lib/apiClient";
import { trackOutcome } from "../../lib/telemetry";
import { useAuthStore } from "../../stores/authStore";
import { usePrivateKey } from "../usePrivateKey";
import { useCommand } from "../useCommand";
import { useOnline } from "../useOnline";

type Decision =
  | { action: "approve"; expectedVersion: number }
  | { action: "reject"; expectedVersion: number; reason: string };

export function useShopReview(id: string, cursor?: string) {
  const focused = useIsFocused();
  const online = useOnline();
  const key = usePrivateKey("shops");
  const client = useQueryClient();
  const submit = useCommand(key);
  const endpoint = `/api/shops/${id}`;
  const review = useQuery({
    queryKey: [...key, id, "review", cursor],
    enabled: focused && online && !!key[0] && !!key[1],
    staleTime: 0,
    queryFn: ({ signal }) =>
      apiClient(
        endpoint + "/review" + (cursor ? `?cursor=${cursor}` : ""),
        shopReviewSchema.refine(
          ({ shop }) => shop.id === id && shop.tenantId === key[0],
        ),
        { signal },
      ),
  });

  const decision = useMutation({
    mutationFn: (intent: Decision) =>
      submit(`${endpoint}/${intent.action}`, shopSchema, {
        method: "POST",
        body: {
          expectedVersion: intent.expectedVersion,
          ...(intent.action === "reject" && {
            reason: shopTransitionSchemas.reject.shape.reason.parse(
              intent.reason,
            ),
          }),
        },
      }),
    onSuccess: (shop) => {
      client.setQueryData<Shop>([...key, id], shop);
    },
    onSettled: (_, error) => {
      if (useAuthStore.getState().user?.id === key[1]) {
        trackOutcome(
          "shop_review",
          !error
            ? "success"
            : error instanceof ApiError && error.status < 500
              ? "rejected"
              : "error",
        );
      }
      if (error instanceof ApiError && error.status !== 409) return;
      // A lost response or concurrent decision can also change the queue,
      // related Orders and totals. Refresh reads, never replay the command.
      for (const resource of [
        "shops",
        "dashboard",
        "orders",
        "notifications",
      ]) {
        void client.invalidateQueries({ queryKey: [key[0], key[1], resource] });
      }
    },
  });

  const denied = [review.error, decision.error].some(
    (error) => error instanceof ApiError && [403, 404].includes(error.status),
  );
  useEffect(() => {
    if (denied) client.removeQueries({ queryKey: [...key, id] });
  }, [client, denied, key, id]);
  const conflict =
    decision.error instanceof ApiError &&
    decision.error.status === 409 &&
    decision.error.current !== undefined;
  return { review, decision, conflict, denied, online };
}
