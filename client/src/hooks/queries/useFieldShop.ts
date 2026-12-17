import { useEffect } from "react";
import { useIsFocused } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  isAvailableShop,
  shopSchema,
  shopSubmissionSchema,
  type Shop,
  type ShopSubmission,
} from "@sales-app/shared";
import { apiClient, ApiError } from "../../lib/apiClient";
import { usePrivateKey } from "../usePrivateKey";
import { useOnline } from "../useOnline";

export function useFieldShop(id: string, submission: boolean) {
  const focused = useIsFocused();
  const online = useOnline();
  const client = useQueryClient();
  const resource = submission ? "shop-submissions" : "shops";
  const [tenantId, userId] = usePrivateKey(resource);
  const endpoint = submission ? "/api/shops/submissions" : "/api/shops";
  const schema = submission
    ? shopSubmissionSchema.refine(
        (shop) =>
          shop.id === id &&
          shop.tenantId === tenantId &&
          shop.registeredByUserId === userId,
      )
    : shopSchema.refine(
        (shop) =>
          shop.id === id && shop.tenantId === tenantId && isAvailableShop(shop),
      );
  const detail = useQuery<Shop | ShopSubmission>({
    queryKey: [tenantId, userId, resource, id],
    enabled: focused && online && !!tenantId && !!userId,
    staleTime: 0,
    queryFn: ({ signal }) => apiClient(`${endpoint}/${id}`, schema, { signal }),
  });
  const denied =
    detail.error instanceof ApiError &&
    [403, 404].includes(detail.error.status);
  useEffect(() => {
    if (denied)
      client.removeQueries({ queryKey: [tenantId, userId, resource, id] });
  }, [client, denied, tenantId, userId, resource, id]);
  return { detail, denied, online, focused };
}
