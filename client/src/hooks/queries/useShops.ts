import { useQuery } from "@tanstack/react-query";
import {
  entityIdSchema,
  shopListSchema,
  shopQuerySchema,
  shopSchema,
} from "@sales-app/shared";
import { apiClient } from "../../lib/apiClient";
import { usePrivateKey } from "../usePrivateKey";
import type { z } from "zod";
import { useListQuery } from "./useListQuery";

export function useShops(
  params: z.input<typeof shopQuerySchema>,
  options?: { enabled: boolean; staleTime: number },
) {
  return useListQuery(
    "shops",
    "/api/shops",
    shopQuerySchema,
    shopListSchema,
    params,
    options,
  );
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
