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

  function errorFor({ data, error, refetch }: UseQueryResult, label: string) {
    if (!online || !error) return null;
    return (
      <LoadError
        message={
          data ? `Couldn’t refresh. Showing saved ${label}.` : error.message
        }
        onRetry={refetch}
      />
    );
  }

  return (
    <TabScreen contentClassName="w-full self-center max-w-6xl p-4 gap-4">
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
          disabled={!online || refreshing}
          onPress={refresh}
          className="w-[48px] px-0 bg-transparent active:bg-stone-border"
        >
          <Ionicons name="refresh-outline" size={22} />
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
      <View className="gap-4 lg:flex-row lg:gap-6">
        <RecentActivity
          kind="orders"
          items={orders.data?.orders}
          loading={online && orders.isPending}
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
          {errorFor(orders, "orders")}
        </RecentActivity>
        <RecentActivity
          kind="visits"
          items={visits.data?.visits}
          loading={online && visits.isPending}
          onViewAll={() => router.push("/visits")}
          onOpen={(id) =>
            router.push({ pathname: "/visits/[id]", params: { id } })
          }
        >
          {errorFor(visits, "visits")}
        </RecentActivity>
      </View>
    </TabScreen>
  );
}
