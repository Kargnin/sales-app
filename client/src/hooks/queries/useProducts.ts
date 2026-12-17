import { productListSchema, productQuerySchema } from "@sales-app/shared";
import type { z } from "zod";
import { useListQuery } from "./useListQuery";
import { useIsFocused } from "expo-router";
import { useAuthStore } from "../../stores/authStore";
import { useOnline } from "../useOnline";

export function useProducts(params: z.input<typeof productQuerySchema>) {
  const focused = useIsFocused();
  const online = useOnline();
  const tenantId = useAuthStore((state) => state.user?.tenantId);
  return useListQuery(
    "products",
    "/api/products",
    productQuerySchema,
    productListSchema.refine(({ products }) =>
      products.every(
        (product) =>
          product.tenantId === tenantId &&
          (!product.archivedAt || params.includeArchived === "true"),
      ),
    ),
    params,
    { enabled: focused && online },
  );
}
