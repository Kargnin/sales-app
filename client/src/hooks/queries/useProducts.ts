import { productListSchema, productQuerySchema } from "@sales-app/shared";
import type { z } from "zod";
import { useListQuery } from "./useListQuery";

export function useProducts(params: z.input<typeof productQuerySchema>) {
  return useListQuery(
    "products",
    "/api/products",
    productQuerySchema,
    productListSchema,
    params,
  );
}
