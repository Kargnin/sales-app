import { useEffect } from "react";
import { useIsFocused } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  adminVisitDetailSchema,
  hasPermission,
  visitForceCloseReceiptSchema,
  visitListSchema,
  visitQuerySchema,
  visitReviewReceiptSchema,
  type VisitReviewCommand,
} from "@sales-app/shared";
import type { z } from "zod";
import { apiClient, ApiError } from "../../lib/apiClient";
import { useAuthStore } from "../../stores/authStore";
import { useCommand } from "../useCommand";
import { useOnline } from "../useOnline";
import { usePrivateKey } from "../usePrivateKey";
import { useListQuery } from "./useListQuery";

function useVisitAccess() {
  const role = useAuthStore((state) => state.user?.role);
  const focused = useIsFocused();
  const online = useOnline();
  return online && focused && !!role && hasPermission(role, "visits:read-all");
}

export function useVisits(params: z.input<typeof visitQuerySchema>) {
  const [tenantId] = usePrivateKey("visits");
  return useListQuery(
    "visits",
    "/api/visits",
    visitQuerySchema,
    visitListSchema.refine(({ visits }) =>
      visits.every((visit) => visit.tenantId === tenantId),
    ),
    params,
    { enabled: useVisitAccess(), staleTime: 0 },
  );
}

export type VisitAction = VisitReviewCommand["decision"] | "force-close";

export function useVisitReview(id: string) {
  const key = usePrivateKey("visits");
  const client = useQueryClient();
  const submit = useCommand(key);
  const endpoint = `/api/visits/${id}`;
  const detail = useQuery({
    queryKey: [...key, id],
    enabled: useVisitAccess(),
    staleTime: 0,
    gcTime: 0,
    queryFn: ({ signal }) =>
      apiClient(
        endpoint,
        adminVisitDetailSchema.refine(
          (visit) => visit.id === id && visit.tenantId === key[0],
        ),
        { signal },
      ),
  });
  const decision = useMutation({
    gcTime: 0,
    mutationFn: async ({
      action,
      reason,
    }: {
      action: VisitAction;
      reason: string;
    }) =>
      action === "force-close"
        ? submit(
            endpoint + "/force-close",
            visitForceCloseReceiptSchema.refine((r) => r.visitId === id),
            { method: "POST", body: { reason } },
          )
        : submit(
            endpoint + "/review",
            visitReviewReceiptSchema.refine(
              (r) =>
                r.visitId === id &&
                r.orders.every((order) => order.visitId === id),
            ),
            { method: "POST", body: { decision: action, reason } },
          ),
    onSettled: (_, error) => {
      if (
        error instanceof ApiError &&
        error.status !== 409 &&
        error.status < 500
      )
        return;
      // A lost acknowledgement can still change the queue and Order holds.
      // Re-read affected views. The command itself requires an explicit retry.
      for (const resource of [
        "visits",
        "orders",
        "dashboard",
        "notifications",
      ]) {
        void client.invalidateQueries({ queryKey: [key[0], key[1], resource] });
      }
    },
  });
  const denied = [detail.error, decision.error].some(
    (error) => error instanceof ApiError && [403, 404].includes(error.status),
  );
  useEffect(() => {
    if (denied) client.removeQueries({ queryKey: [...key, id] });
  }, [client, denied, key, id]);
  const conflict =
    decision.error instanceof ApiError && decision.error.status === 409;
  return { detail, decision, denied, conflict };
}
