import { useQuery } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";
import {
  adminOrderDetailSchema,
  canReadOrder,
  entityIdSchema,
  hasPermission,
  orderListSchema,
  orderQuerySchema,
  orderSummarySchema,
  salesmanOrderDetailSchema,
  type OrderDetail,
  type User,
} from "@sales-app/shared";
import { apiClient } from "../../lib/apiClient";
import { usePrivateKey } from "../usePrivateKey";
import { useOnline } from "../useOnline";
import { useAuthStore } from "../../stores/authStore";
import type { z } from "zod";
import { useListQuery } from "./useListQuery";

export function useOrders(params: z.input<typeof orderQuerySchema>) {
  const focused = useIsFocused();
  const online = useOnline();
  const role = useAuthStore((state) => state.user?.role);
  return useListQuery(
    "orders",
    "/api/orders",
    orderQuerySchema,
    orderListSchema,
    params,
    {
      enabled:
        focused && online && !!role && hasPermission(role, "orders:read-all"),
      staleTime: 0,
    },
  );
}

export function useOrder(id: string, user: User) {
  const key = usePrivateKey("orders");
  const focused = useIsFocused();
  const online = useOnline();
  const { role, tenantId } = user;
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
            canReadOrder(
              { sub: user.id, role, tenantId },
              { ...order, tenantId },
            ),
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
