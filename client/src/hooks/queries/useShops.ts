import { useQuery } from "@tanstack/react-query";
import {
  entityIdSchema,
  shopListSchema,
  shopQuerySchema,
  shopSchema,
} from "@sales-app/shared";
import { apiClient } from "../../lib/apiClient";
import { usePrivateKey } from "../usePrivateKey";

export function useShops(page = 1) {
  const key = usePrivateKey("shops");
  const query = shopQuerySchema.parse({ page });
  return useQuery({
    queryKey: [...key, query],
    queryFn: ({ signal }) =>
      apiClient(
        `/api/shops?page=${query.page}&limit=${query.limit}`,
        shopListSchema,
        { signal },
      ),
  });
}

export function useShop(id: string) {
  const key = usePrivateKey("shops");
  return useQuery({
    queryKey: [...key, id],
    queryFn: ({ signal }) =>
      apiClient(`/api/shops/${entityIdSchema.parse(id)}`, shopSchema, {
        signal,
      }),
  });
}
