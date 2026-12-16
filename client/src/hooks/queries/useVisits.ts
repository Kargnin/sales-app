import { visitListSchema, visitQuerySchema } from "@sales-app/shared";
import type { z } from "zod";
import { useListQuery } from "./useListQuery";

export function useVisits(params: z.input<typeof visitQuerySchema>) {
  return useListQuery(
    "visits",
    "/api/visits",
    visitQuerySchema,
    visitListSchema,
    params,
  );
}
