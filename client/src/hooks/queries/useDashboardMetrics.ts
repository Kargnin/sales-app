import { useIsFocused } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { dashboardMetricsSchema } from "@sales-app/shared";
import { apiClient } from "../../lib/apiClient";
import { usePrivateKey } from "../usePrivateKey";

export function useDashboardMetrics() {
  const key = usePrivateKey("dashboard");
  return useQuery({
    queryKey: [...key, "metrics"],
    enabled: useIsFocused() && !!key[0] && !!key[1],
    staleTime: 0,
    queryFn: ({ signal }) =>
      apiClient("/api/dashboard/metrics", dashboardMetricsSchema, { signal }),
  });
}
