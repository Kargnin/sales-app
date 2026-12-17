import { TabScreen } from "../../src/components/layout/TabScreen";
import { View } from "react-native";
import { NewOrderButton } from "../../src/features/orders/new-order-button";
import { Text } from "../../src/components/ui/text";
import { MetricsGrid } from "../../src/features/dashboard/metrics-grid";
import { RecentVisitsList } from "../../src/features/dashboard/recent-visits-list";

export default function DashboardScreen() {
  return (
    <TabScreen contentClassName="gap-4 py-4">
      <View className="flex-row flex-wrap gap-2 items-center justify-between px-4">
        <Text variant="heading-sm" color="charcoal">
          Overview
        </Text>
        <NewOrderButton />
      </View>
      <MetricsGrid />
      <RecentVisitsList />
    </TabScreen>
  );
}
