import { Pressable, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Button } from "../../components/ui/button";
import { Text } from "../../components/ui/text";
import { formatCurrency } from "../../lib/format";
import type { useDashboardMetrics } from "../../hooks/queries/useDashboardMetrics";

export function FieldOverview({
  metrics,
  online,
  onOrders,
  onVisits,
  onPending,
}: {
  metrics: ReturnType<typeof useDashboardMetrics>;
  online: boolean;
  onOrders: () => void;
  onVisits: () => void;
  onPending: () => void;
}) {
  const { data, denied, isFetching, error, refetch } = metrics;
  if (denied)
    return <Text role="alert">You don’t have access to your activity.</Text>;
  if (!online && !data) return <Text>Reconnect to load your activity.</Text>;
  if (!data && !error)
    return (
      <View
        accessible
        accessibilityLabel="Loading my activity"
        className="h-24 rounded-10 bg-stone-border"
      />
    );
  const pending =
    data &&
    (data.pendingApprovals === 1
      ? "1 shop awaiting approval"
      : `${data.pendingApprovals} shops awaiting approval`);
  const cards = data && [
    {
      label: "My order value",
      value: formatCurrency(data.totalRevenue),
      hint: "Open my orders",
      onPress: onOrders,
    },
    {
      label: "Accepted visits",
      value: data.totalVisits,
      hint: "Open my visit history",
      onPress: onVisits,
    },
  ];
  return (
    <View className="gap-2">
      {!online ? (
        <Text>Showing saved activity.</Text>
      ) : error ? (
        <View className="flex-row items-center gap-2">
          <Text role="alert" className="flex-1">
            {data
              ? "Couldn’t refresh. Showing saved activity."
              : "Couldn’t load your activity."}
          </Text>
          <Button
            variant="secondary"
            className="px-4"
            accessibilityLabel="Retry activity"
            loading={isFetching}
            onPress={() => void refetch()}
          >
            Retry
          </Button>
        </View>
      ) : null}
      {data && (
        <>
          <View className="flex-row flex-wrap gap-2">
            {cards?.map(({ label, value, hint, onPress }) => (
              <Pressable
                key={label}
                accessibilityRole="button"
                accessibilityLabel={`${label}, ${value}, all time`}
                accessibilityHint={hint}
                className="grow max-w-full rounded-10 border border-stone-border bg-surface px-3 py-2 active:bg-surface-recessed"
                onPress={onPress}
              >
                <View className="flex-row items-center justify-between gap-1">
                  <Text variant="label-medium" className="shrink">
                    {label}
                  </Text>
                  <Ionicons name="chevron-forward" size={16} />
                </View>
                <Text
                  variant="heading-sm"
                  color="midnight"
                  className="tabular-nums"
                >
                  {value}
                </Text>
              </Pressable>
            ))}
          </View>
          <Text variant="caption">All time · Excludes cancelled orders</Text>
          {data.pendingApprovals > 0 && (
            <Pressable
              accessibilityRole="button"
              accessibilityHint="Open my pending submissions"
              accessibilityLabel={pending}
              className="flex-row min-h-[48px] items-center justify-between rounded-10 px-3 bg-mascot-peach/25 active:bg-mascot-peach"
              onPress={onPending}
            >
              <Text className="shrink" variant="label-medium" color="midnight">
                {pending}
              </Text>
              <Ionicons name="chevron-forward" size={16} />
            </Pressable>
          )}
        </>
      )}
    </View>
  );
}
