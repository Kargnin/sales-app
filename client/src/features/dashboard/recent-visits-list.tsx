import { View } from "react-native";
import { router } from "expo-router";
import { Button } from "../../components/ui/button";
import { Text } from "../../components/ui/text";
import { useVisits } from "../../hooks/queries/useVisits";
import { ApiError } from "../../lib/apiClient";
import { VisitRow } from "../visits/visit-row";

export function RecentVisitsList() {
  const { data, isLoading, error, refetch } = useVisits({ page: 1, limit: 5 });
  if (error instanceof ApiError && error.status === 403)
    return (
      <Text className="px-4" role="alert">
        Access to visits denied.
      </Text>
    );

  return (
    <View className="px-4 gap-3">
      <View className="flex-row items-center flex-wrap gap-2 justify-between">
        <Text role="heading" variant="heading-sm" color="charcoal">
          Recent Visits
        </Text>
        <Button
          variant="secondary"
          className="px-4"
          onPress={() => router.push("/visits")}
        >
          Visit history
        </Button>
      </View>
      {isLoading && (
        <View className="gap-2 py-2" accessibilityLabel="Loading recent visits">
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
      {data?.visits.map((item) => (
        <VisitRow
          key={item.id}
          visit={item}
          onPress={() =>
            router.push({ pathname: "/visits/[id]", params: { id: item.id } })
          }
        />
      ))}
    </View>
  );
}
