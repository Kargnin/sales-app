import { Pressable, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { DashboardMetrics } from "@sales-app/shared";
import { useAdminLayout } from "../../components/layout/use-admin-layout";
import { Card } from "../../components/ui/card";
import { Text } from "../../components/ui/text";
import { formatCurrency } from "../../lib/format";
import { cn } from "../../lib/utils";

export function MetricsGrid({
  data,
  onReview,
}: {
  data: DashboardMetrics | undefined;
  onReview: () => void;
}) {
  const { contentWidth: availableWidth } = useAdminLayout();
  const amount = data && formatCurrency(data.totalRevenue);
  const wide = availableWidth >= 900;
  const longAmount = amount && amount.length > (wide ? 18 : 10);
  const cell = cn(
    "flex-1 gap-2 p-3 sm:p-4",
    availableWidth < 350
      ? "min-w-full"
      : !wide || longAmount
        ? "min-w-[46%]"
        : "min-w-[22%]",
  );
  return (
    <View
      className="flex-row flex-wrap gap-3"
      accessible={!data}
      accessibilityLabel={!data ? "Loading overview" : undefined}
    >
      {!data ? (
        ["value", "salesmen", "approvals", "visits"].map((key) => (
          <View
            key={key}
            className={cn(cell, "h-32 rounded-10 bg-stone-border")}
          />
        ))
      ) : (
        <>
          <Card
            className={cn(
              cell,
              wide && !longAmount && "flex-[1.3]",
              availableWidth < 600 && longAmount && "min-w-full",
            )}
          >
            <Text variant="label-medium">Order value</Text>
            <Text variant="heading" color="midnight" className="tabular-nums">
              {amount}
            </Text>
            <Text variant="caption">All time · Excludes cancellations</Text>
          </Card>
          <Card className={cell}>
            <Text variant="label-medium">Active Salesmen</Text>
            <Text variant="heading" color="midnight" className="tabular-nums">
              {data.activeSalesmen}
            </Text>
            <Text variant="caption">Current accounts</Text>
          </Card>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Shops awaiting approval, ${data.pendingApprovals}`}
            className={cn(
              cell,
              "bg-surface rounded-10 border border-stone-border active:bg-surface-recessed",
              data.pendingApprovals > 0 &&
                "border-mascot-peach bg-mascot-peach/25 active:bg-mascot-peach",
            )}
            onPress={onReview}
          >
            <Text variant="label-medium" color="midnight">
              Pending approvals
            </Text>
            <Text variant="heading" color="midnight" className="tabular-nums">
              {data.pendingApprovals}
            </Text>
            <View className="flex-row items-center gap-2">
              <Text
                variant="caption"
                className="shrink font-body-semibold"
                color="midnight"
              >
                Review shops
              </Text>
              <Ionicons name="arrow-forward" size={16} />
            </View>
          </Pressable>
          <Card className={cell}>
            <Text variant="label-medium">Accepted visits</Text>
            <Text variant="heading" color="midnight" className="tabular-nums">
              {data.totalVisits}
            </Text>
            <Text variant="caption">All time · GPS or Admin</Text>
          </Card>
        </>
      )}
    </View>
  );
}
