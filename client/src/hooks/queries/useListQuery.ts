import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { PageQuery } from "@sales-app/shared";
import type { z } from "zod";
import { ApiError, apiClient } from "../../lib/apiClient";
import { usePrivateKey } from "../usePrivateKey";

// A denied resource must not reappear from another cached page or filter.
export function useDiscardDeniedData(resource: string, denied: boolean) {
  const [tenantId, userId] = usePrivateKey(resource);
  const client = useQueryClient();
  useEffect(() => {
    if (denied)
      client.removeQueries({ queryKey: [tenantId, userId, resource] });
  }, [client, denied, tenantId, userId, resource]);
}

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
  const list = useQuery({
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
  useDiscardDeniedData(
    resource,
    list.error instanceof ApiError && list.error.status === 403,
  );
  return list;
}
