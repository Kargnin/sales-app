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

export function useOrders(page: number) {
  const key = usePrivateKey("orders");
  return useQuery({
    queryKey: [...key, { page }],
    queryFn: ({ signal }) => {
      const query = orderQuerySchema.parse({ page });
      return apiClient(
        `/api/orders?page=${query.page}&limit=${query.limit}`,
        orderListSchema,
        { signal },
      );
    },
  });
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
