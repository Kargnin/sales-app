import { useQuery } from "@tanstack/react-query";
import type { Region } from "react-native-maps";
import {
  hasPermission,
  isAvailableShop,
  shopMapQuerySchema,
  shopMapSchema,
  type ShopMapQuery,
} from "@sales-app/shared";
import { ApiError, apiClient } from "../../lib/apiClient";
import { useAuthStore } from "../../stores/authStore";
import { usePrivateKey } from "../usePrivateKey";
import { useDiscardDeniedData } from "./useListQuery";

export type ShopMapFilters = Pick<
  ShopMapQuery,
  "search" | "approvalStatus" | "includeArchived"
>;

export function shopMapBounds({
  latitude,
  longitude,
  latitudeDelta,
  longitudeDelta,
}: Region) {
  const west = longitude - longitudeDelta / 2;
  const east = longitude + longitudeDelta / 2;
  // Preserve a west > east pair for views crossing the date line.
  return {
    north: Math.min(90, latitude + latitudeDelta / 2),
    south: Math.max(-90, latitude - latitudeDelta / 2),
    west: longitudeDelta >= 360 ? -180 : west < -180 ? west + 360 : west,
    east: longitudeDelta >= 360 ? 180 : east > 180 ? east - 360 : east,
  };
}

export function useShopMap(
  filters: ShopMapFilters,
  area: Region | undefined,
  online: boolean,
) {
  const key = usePrivateKey("shops");
  const role = useAuthStore((state) => state.user?.role);
  const params = area && { ...shopMapBounds(area), ...filters };
  const query = useQuery({
    queryKey: [...key, "map", role, params],
    enabled:
      online &&
      !!params &&
      !!key[0] &&
      !!key[1] &&
      !!role &&
      hasPermission(role, "shops:read"),
    // Use the bounded private cache, but always recheck on returning to a map.
    staleTime: 0,
    // The online transition already enables the query and triggers a read.
    refetchOnReconnect: false,
    queryFn: ({ signal }) =>
      apiClient(
        "/api/shops/map",
        role && hasPermission(role, "shops:read-all")
          ? shopMapSchema
          : shopMapSchema.refine(({ shops }) => shops.every(isAvailableShop)),
        {
          method: "POST",
          body: shopMapQuerySchema.parse(params),
          signal,
        },
      ),
  });
  const denied =
    query.error instanceof ApiError && [403, 404].includes(query.error.status);
  useDiscardDeniedData("shops", denied);
  return { query, denied };
}
