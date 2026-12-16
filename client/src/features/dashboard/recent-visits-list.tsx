import { View } from "react-native";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { Text } from "../../components/ui/text";
import { useVisits } from "../../hooks/queries/useVisits";

const sessionLabels = {
  active: "Active",
  completed: "Completed",
  expired: "Expired",
  force_closed: "Force closed",
};

const reviewLabels = {
  review_required: "Needs review",
  auto_verified: "Automatically verified",
  admin_accepted: "Accepted by Admin",
  admin_rejected: "Rejected by Admin",
};

export function RecentVisitsList() {
  const { data, isLoading, error, refetch } = useVisits({ page: 1, limit: 5 });

  return (
    <View className="px-4 gap-3">
      <Text variant="heading-sm" color="charcoal">
        Recent Visits
      </Text>
      <Card className="gap-3">
        {isLoading && (
          <View
            className="gap-2 py-2"
            accessibilityLabel="Loading recent visits"
          >
            <View className="bg-stone-border rounded w-[40%] h-3.5" />
            <View className="bg-stone-border rounded w-[60%] h-3" />
          </View>
        )}
        {error && (
          <>
            <Text role="alert">
              {data
                ? "Couldn’t refresh visits. Showing saved visits."
                : error.message}
            </Text>
            <Button variant="secondary" onPress={() => refetch()}>
              Retry
            </Button>
          </>
        )}
        {data?.visits.length === 0 && <Text>No visits recorded yet.</Text>}
        {data?.visits.map((item, index) => (
          <View
            key={item.id}
            className={index ? "border-t border-stone-border pt-3" : undefined}
          >
            <View className="flex-row items-center gap-2">
              <Text className="flex-1" variant="label-medium" color="charcoal">
                {item.shopName}
              </Text>
              <Text variant="caption">{sessionLabels[item.sessionStatus]}</Text>
            </View>
            <Text variant="caption">
              {new Date(item.startedAt).toLocaleString()} ·{" "}
              {reviewLabels[item.reviewStatus]}
            </Text>
          </View>
        ))}
      </Card>
    </View>
  );
}
