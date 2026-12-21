import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError } from "../../lib/apiClient";
import { useDashboardMetrics } from "./useDashboardMetrics";
import { useAuthStore } from "../../stores/authStore";
import { useOnline } from "../useOnline";
import { useOrders } from "./useOrders";
import { useVisits } from "./useVisits";

const recent = { page: 1, limit: 3 };

export function useDashboard() {
  const client = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const online = useOnline();
  const metrics = useDashboardMetrics();
  const orders = useOrders(recent);
  const visits = useVisits(recent);
  const sections = [metrics, orders, visits];
  const denied = sections.some(
    ({ error }) => error instanceof ApiError && error.status === 403,
  );
  useEffect(() => {
    if (!denied || !user) return;
    // A denied Admin read is not a transient outage. Drop all three previews.
    const scope = [user.tenantId, user.id];
    client.removeQueries({ queryKey: [...scope, "dashboard", "metrics"] });
    for (const resource of ["orders", "visits"]) {
      client.removeQueries({
        queryKey: [...scope, resource, recent],
        exact: true,
      });
    }
  }, [client, denied, user]);

  return {
    metrics,
    orders,
    visits,
    denied,
    online,
    refreshing: sections.some(({ isFetching }) => isFetching),
    refresh() {
      for (const section of sections) void section.refetch();
    },
  };
}
