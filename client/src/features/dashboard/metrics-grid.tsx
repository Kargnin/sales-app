import { View } from "react-native";
import { Card } from "../../components/ui/card";
import { Text } from "../../components/ui/text";
import { LoadError } from "../../components/shared/LoadError";
import { useDashboardMetrics } from "../../hooks/queries/useDashboardMetrics";
import { formatCurrency } from "../../lib/format";

function MetricCard({
  label,
  value,
}: {
  label: string;
  value: string | number;
}) {
  return (
    <Card className="flex-1 min-w-[46%] md:min-w-[22%] gap-2 p-4">
      <Text variant="label-medium">{label}</Text>
      <Text variant="heading" color="midnight">
        {value}
      </Text>
    </Card>
  );
}

export function MetricsGrid() {
  const { data, isPending, error, refetch } = useDashboardMetrics();

  return (
    <View className="gap-3 px-4">
      {error && (
        <LoadError
          message={
            data
              ? "Couldn’t refresh the overview. Showing saved totals."
              : error.message
          }
          onRetry={refetch}
        />
      )}
      <View className="flex-row flex-wrap gap-3">
        {isPending &&
          ["sales", "salesmen", "approvals", "visits"].map((key) => (
            <View
              key={key}
              className="flex-1 min-w-[46%] md:min-w-[22%] h-24 bg-stone-border rounded-10"
            />
          ))}
        {data && (
          <>
            <MetricCard
              label="Total sales"
              value={formatCurrency(data.totalRevenue)}
            />
            <MetricCard label="Active salesmen" value={data.activeSalesmen} />
            <MetricCard
              label="Shops awaiting approval"
              value={data.pendingApprovals}
            />
            <MetricCard label="Accepted visits" value={data.totalVisits} />
          </>
        )}
      </View>
    </View>
  );
}
