import { TabScreen } from "../../src/components/layout/TabScreen";
import { Text } from "../../src/components/ui/text";
import { MetricsGrid } from "../../src/features/dashboard/metrics-grid";
import { RecentVisitsList } from "../../src/features/dashboard/recent-visits-list";

export default function DashboardScreen() {
  return (
    <TabScreen contentClassName="gap-4 py-4">
      <Text variant="heading-sm" color="charcoal" className="px-4">
        Overview
      </Text>
      <MetricsGrid />
      <RecentVisitsList />
    </TabScreen>
  );
}
