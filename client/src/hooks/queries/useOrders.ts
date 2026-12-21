import { useQuery } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";
import {
  adminOrderDetailSchema,
  canReadOrder,
  entityIdSchema,
  hasPermission,
  isTeamRefundFilter,
  orderListSchema,
  orderQuerySchema,
  orderSummarySchema,
  salesmanOrderDetailSchema,
  type OrderDetail,
  type OrderListItem,
  type User,
} from "@sales-app/shared";
import { apiClient } from "../../lib/apiClient";
import { usePrivateKey } from "../usePrivateKey";
import { useOnline } from "../useOnline";
import { useAuthStore } from "../../stores/authStore";
import type { z } from "zod";
import { useListQuery } from "./useListQuery";

function readableOrder(user: User, order: OrderListItem) {
  const { id: sub, role, tenantId } = user;
  return (
    canReadOrder({ sub, role, tenantId }, { ...order, tenantId }) &&
    (hasPermission(role, "orders:read-all") ||
      order.createdByUserId === sub ||
      (order.visitId === null && order.activeHolds.length === 0))
  );
}

export function useOrders(
  params: z.input<typeof orderQuerySchema>,
  enabled = true,
) {
  const focused = useIsFocused();
  const online = useOnline();
  const user = useAuthStore((state) => state.user);
  return useListQuery(
    "orders",
    "/api/orders",
    orderQuerySchema,
    orderListSchema.refine(({ orders }) =>
      orders.every((order) => {
        if (!user) return false;
        if (hasPermission(user.role, "orders:read-all")) return true;
        if (!isTeamRefundFilter(params.status))
          return order.createdByUserId === user.id;
        return (
          order.refundStatus === params.status && readableOrder(user, order)
        );
      }),
    ),
    params,
    {
      enabled:
        enabled &&
        focused &&
        online &&
        !!user &&
        hasPermission(user.role, "orders:read"),
      staleTime: 0,
    },
  );
}

export function useOrder(id: string, user: User) {
  const key = usePrivateKey("orders");
  const focused = useIsFocused();
  const online = useOnline();
  const { role } = user;
  return useQuery<OrderDetail>({
    queryKey: [...key, id],
    enabled: focused && online && hasPermission(role, "orders:read"),
    staleTime: 0,
    queryFn: ({ signal }) => {
      if (!entityIdSchema.safeParse(id).success)
        throw new Error("Invalid order link.");
      const endpoint = `/api/orders/${id}`;
      if (hasPermission(role, "orders:read-all"))
        return apiClient(
          endpoint,
          adminOrderDetailSchema.refine((order) => order.id === id),
          { signal },
        );
      return apiClient(
        endpoint,
        salesmanOrderDetailSchema.refine(
          (order) =>
            order.id === id &&
            readableOrder(user, order) &&
            (user.id === order.createdByUserId ||
              (order.shareUrl === null &&
                order.visit === null &&
                order.history.length === 0)),
        ),
        { signal },
      );
    },
  });
}

// Mount with the preview so every opening reads current public-safe statuses.
export function useOrderSummary(id: string) {
  const key = usePrivateKey("orders");
  const online = useOnline();
  return useQuery({
    queryKey: [...key, id, "summary"],
    enabled: online,
    staleTime: 0,
    gcTime: 0,
    queryFn: ({ signal }) =>
      apiClient(
        `/api/orders/${entityIdSchema.parse(id)}/summary`,
        orderSummarySchema.refine((summary) => summary.id === id),
        { signal },
      ),
  });
}
