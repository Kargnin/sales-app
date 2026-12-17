import { router } from "expo-router";
import { View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { UseQueryResult } from "@tanstack/react-query";
import { TabScreen } from "../../src/components/layout/TabScreen";
import { AccessDenied } from "../../src/components/layout/route-guard";
import { LoadError } from "../../src/components/shared/LoadError";
import { Button } from "../../src/components/ui/button";
import { Text } from "../../src/components/ui/text";
import { MetricsGrid } from "../../src/features/dashboard/metrics-grid";
import { RecentActivity } from "../../src/features/dashboard/recent-activity";
import { NewOrderButton } from "../../src/features/orders/new-order-button";
import { useDashboard } from "../../src/hooks/queries/useDashboard";
import { useUIStore } from "../../src/stores/uiStore";

export default function DashboardScreen() {
  const { metrics, orders, visits, online, refreshing, refresh, denied } =
    useDashboard();
  if (denied) return <AccessDenied />;

  function errorFor(
    { data, error, refetch, isFetching }: UseQueryResult,
    label: string,
    items?: readonly unknown[],
  ) {
    if (!online || !error) return null;
    return (
      <LoadError
        message={
          data && items?.length !== 0
            ? `Couldn’t refresh. Showing saved ${label}.`
            : error.message
        }
        onRetry={refetch}
        retrying={isFetching}
      />
    );
  }

  return (
    <TabScreen contentClassName="w-full self-center max-w-5xl p-4 gap-4">
      <View className="flex-row flex-wrap gap-2 items-center justify-between">
        <Text
          role="heading"
          variant="heading"
          color="charcoal"
          className="mr-auto"
        >
          Overview
        </Text>
        <Button
          variant="secondary"
          accessibilityLabel="Refresh dashboard"
          loading={online && refreshing}
          disabled={!online}
          onPress={refresh}
          className="w-[48px] px-0 bg-transparent active:bg-stone-border"
        >
          {!(online && refreshing) && (
            <Ionicons name="refresh-outline" size={22} />
          )}
        </Button>
        <NewOrderButton />
      </View>
      {!online && (
        <Text role="alert">
          You’re offline. Reconnect to update the dashboard.
        </Text>
      )}
      {errorFor(metrics, "totals")}
      {(metrics.data || (metrics.isPending && online)) && (
        <MetricsGrid
          data={metrics.data}
          onReview={() => router.push("/shop-approvals")}
        />
      )}
      <View className="gap-4 md:flex-row md:gap-6">
        <RecentActivity
          kind="orders"
          items={orders.data?.orders}
          loading={online && orders.isPending}
          current={online && orders.isSuccess && !orders.isFetching}
          onViewAll={() => {
            useUIStore.getState().resetOrderList();
            router.push("/(admin)/orders");
          }}
          onOpen={(id) =>
            router.push(
              { pathname: "/(admin)/orders/[id]", params: { id } },
              { withAnchor: true },
            )
          }
        >
          {errorFor(orders, "orders", orders.data?.orders)}
        </RecentActivity>
        <RecentActivity
          kind="visits"
          items={visits.data?.visits}
          loading={online && visits.isPending}
          current={online && visits.isSuccess && !visits.isFetching}
          onViewAll={() => router.push("/visits")}
          onOpen={(id) =>
            router.push({ pathname: "/visits/[id]", params: { id } })
          }
        >
          {errorFor(visits, "visits", visits.data?.visits)}
        </RecentActivity>
      </View>
    </TabScreen>
  );
}
