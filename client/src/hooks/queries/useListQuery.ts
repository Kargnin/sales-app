import { useQuery } from "@tanstack/react-query";
import type { PageQuery } from "@sales-app/shared";
import type { z } from "zod";
import { apiClient } from "../../lib/apiClient";
import { usePrivateKey } from "../usePrivateKey";

export function useListQuery<
  Params extends z.ZodType<PageQuery, z.ZodTypeDef, unknown>,
  Result extends z.ZodTypeAny,
>(
  resource: string,
  endpoint: string,
  paramsSchema: Params,
  responseSchema: Result,
  params: z.input<Params>,
  options?: { enabled?: boolean; staleTime?: number },
) {
  const key = usePrivateKey(resource);
  return useQuery({
    queryKey: [...key, params],
    ...options,
    enabled: !!key[0] && !!key[1] && options?.enabled !== false,
    queryFn: ({ signal }) => {
      // The parsed page defaults to one even when continuing by cursor.
      // Only one position is valid on the wire.
      const { cursor, page, limit, ...filters } = paramsSchema.parse(params);
      const query = new URLSearchParams(
        cursor ? { cursor } : { page: String(page) },
      );
      query.set("limit", String(limit));
      for (const [name, value] of Object.entries(filters)) {
        if (value !== undefined && value !== "") query.set(name, String(value));
      }
      return apiClient(`${endpoint}?${query}`, responseSchema, { signal });
    },
  });
}
