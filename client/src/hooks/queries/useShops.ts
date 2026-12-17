import { useEffect } from "react";
import { useIsFocused } from "expo-router";
import { useCommand } from "../useCommand";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type UpdateShopInput,
  type Shop,
  shopListSchema,
  shopQuerySchema,
  shopSchema,
} from "@sales-app/shared";
import { apiClient, ApiError } from "../../lib/apiClient";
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

export type ShopAction = "archive" | "restore" | "confirm-location";

type ShopChange =
  | { action: "edit"; body: UpdateShopInput }
  | { action: ShopAction; shop: Shop };

export function useShop(id: string) {
  const key = usePrivateKey("shops");
  const client = useQueryClient();
  const focused = useIsFocused();
  const submit = useCommand(key);
  const endpoint = `/api/shops/${id}`;
  const schema = shopSchema.refine(
    (shop) => shop.id === id && shop.tenantId === key[0],
  );
  const detail = useQuery({
    queryKey: [...key, id],
    enabled: focused && !!key[0] && !!key[1],
    staleTime: 0,
    queryFn: ({ signal }) => apiClient(endpoint, schema, { signal }),
  });
  const change = useMutation({
    mutationFn: (intent: ShopChange) => {
      if (intent.action === "edit")
        return submit(endpoint, schema, { method: "PATCH", body: intent.body });
      const confirm = intent.action === "confirm-location";
      const path = confirm ? "reference-location/confirm" : intent.action;
      return submit(`${endpoint}/${path}`, schema, {
        method: "POST",
        body: {
          expectedVersion: intent.shop.version,
          ...(confirm && {
            expectedReferenceLocationRevisionId:
              intent.shop.currentReferenceLocationRevisionId,
          }),
        },
      });
    },
    onSettled: (updated, error) => {
      if (!updated && !(error instanceof ApiError && error.status === 409))
        return;
      const current =
        updated ??
        (error instanceof ApiError && schema.safeParse(error.current).data);
      if (current) {
        client.setQueryData<Shop>([...key, id], (previous) =>
          previous && previous.version > current.version ? previous : current,
        );
      }
      void client.invalidateQueries({ queryKey: key });
      void client.invalidateQueries({
        queryKey: [key[0], key[1], "dashboard"],
      });
    },
  });

  const denied = [detail.error, change.error].some(
    (error) => error instanceof ApiError && [403, 404].includes(error.status),
  );
  useEffect(() => {
    if (denied) client.removeQueries({ queryKey: [...key, id] });
  }, [client, denied, id, key]);
  const conflict =
    change.error instanceof ApiError &&
    change.error.status === 409 &&
    change.error.current !== undefined;
  return { detail, change, denied, conflict, focused };
}
