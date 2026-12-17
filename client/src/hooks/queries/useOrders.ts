import { useQuery } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";
import {
  adminOrderDetailSchema,
  entityIdSchema,
  hasPermission,
  orderListSchema,
  orderQuerySchema,
} from "@sales-app/shared";
import { apiClient } from "../../lib/apiClient";
import { usePrivateKey } from "../usePrivateKey";
import { useAuthStore } from "../../stores/authStore";
import type { z } from "zod";
import { useListQuery } from "./useListQuery";

export function useOrders(params: z.input<typeof orderQuerySchema>) {
  const focused = useIsFocused();
  const role = useAuthStore((state) => state.user?.role);
  return useListQuery(
    "orders",
    "/api/orders",
    orderQuerySchema,
    orderListSchema,
    params,
    {
      enabled: focused && !!role && hasPermission(role, "orders:read-all"),
      staleTime: 0,
    },
  );
}

export function useOrder(id: string) {
  const key = usePrivateKey("orders");
  const focused = useIsFocused();
  const role = useAuthStore((state) => state.user?.role);
  return useQuery({
    queryKey: [...key, id],
    enabled: focused && !!role && hasPermission(role, "orders:read-all"),
    staleTime: 0,
    queryFn: ({ signal }) => {
      if (!entityIdSchema.safeParse(id).success)
        throw new Error("Invalid order link.");
      return apiClient(
        `/api/orders/${id}`,
        adminOrderDetailSchema.refine((order) => order.id === id),
        { signal },
      );
    },
  });
}
