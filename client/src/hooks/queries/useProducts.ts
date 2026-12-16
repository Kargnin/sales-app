import { useQuery } from "@tanstack/react-query";
import { productListSchema, productQuerySchema } from "@sales-app/shared";
import { apiClient } from "../../lib/apiClient";
import { usePrivateKey } from "../usePrivateKey";

export function useProducts(page: number, search: string) {
  const key = usePrivateKey("products");
  return useQuery({
    queryKey: [...key, { page, search }],
    queryFn: ({ signal }) => {
      const query = productQuerySchema.parse({ page, search });
      const path = `/api/products?page=${query.page}&limit=${query.limit}`;
      return apiClient(
        query.search
          ? `${path}&search=${encodeURIComponent(query.search)}`
          : path,
        productListSchema,
        { signal },
      );
    },
  });
}
