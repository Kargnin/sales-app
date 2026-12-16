import { useQuery } from "@tanstack/react-query";
import {
  adminOrderDetailSchema,
  entityIdSchema,
  hasPermission,
  orderListSchema,
  orderQuerySchema,
  salesmanOrderDetailSchema,
} from "@sales-app/shared";
import { apiClient } from "../../lib/apiClient";
import { usePrivateKey } from "../usePrivateKey";
import { useAuthStore } from "../../stores/authStore";
import type { z } from "zod";
import { useListQuery } from "./useListQuery";

export function useOrders(params: z.input<typeof orderQuerySchema>) {
  return useListQuery(
    "orders",
    "/api/orders",
    orderQuerySchema,
    orderListSchema,
    params,
  );
}

export function useOrder(id: string) {
  const key = usePrivateKey("orders");
  const role = useAuthStore((state) => state.user?.role);
  return useQuery({
    queryKey: [...key, id],
    enabled: !!role && hasPermission(role, "orders:read"),
    queryFn: ({ signal }) => {
      if (!entityIdSchema.safeParse(id).success)
        throw new Error("Invalid order link.");
      return apiClient(
        `/api/orders/${id}`,
        role && hasPermission(role, "orders:read-all")
          ? adminOrderDetailSchema
          : salesmanOrderDetailSchema,
        { signal },
      );
    },
  });
}
