import { useIsFocused } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { dashboardMetricsSchema, hasPermission } from "@sales-app/shared";
import { apiClient } from "../../lib/apiClient";
import { useAuthStore } from "../../stores/authStore";
import { usePrivateKey } from "../usePrivateKey";

export function useDashboardMetrics() {
  const key = usePrivateKey("dashboard");
  const role = useAuthStore((state) => state.user?.role);
  return useQuery({
    queryKey: [...key, "metrics"],
    enabled:
      useIsFocused() && !!role && hasPermission(role, "dashboard:read-all"),
    staleTime: 0,
    queryFn: ({ signal }) =>
      apiClient("/api/dashboard/metrics", dashboardMetricsSchema, { signal }),
  });
}
