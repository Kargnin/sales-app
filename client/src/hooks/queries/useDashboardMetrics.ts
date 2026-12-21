import { useIsFocused } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { dashboardMetricsSchema, hasPermission } from "@sales-app/shared";
import { apiClient, ApiError } from "../../lib/apiClient";
import { useAuthStore } from "../../stores/authStore";
import { usePrivateKey } from "../usePrivateKey";
import { useOnline } from "../useOnline";
import { useDiscardDeniedData } from "./useListQuery";

export function useDashboardMetrics(enabled = true) {
  const key = usePrivateKey("dashboard");
  const online = useOnline();
  const role = useAuthStore((state) => state.user?.role);
  const query = useQuery({
    queryKey: [...key, "metrics"],
    enabled:
      useIsFocused() &&
      enabled &&
      online &&
      !!role &&
      hasPermission(role, "dashboard:read"),
    staleTime: 0,
    queryFn: ({ signal }) =>
      apiClient("/api/dashboard/metrics", dashboardMetricsSchema, { signal }),
  });
  const denied = query.error instanceof ApiError && query.error.status === 403;
  useDiscardDeniedData("dashboard", denied);
  return { ...query, denied };
}
