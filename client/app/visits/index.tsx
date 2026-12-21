import { useState } from "react";
import { FlatList, View } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PageHeader } from "../../src/components/layout/page-header";
import { AccessDenied } from "../../src/components/layout/route-guard";
import { ListToolbar } from "../../src/components/shared/FilterToolbar";
import { LoadError } from "../../src/components/shared/LoadError";
import { PageControls } from "../../src/components/shared/PageControls";
import { Card } from "../../src/components/ui/card";
import { Text } from "../../src/components/ui/text";
import {
  HistoryShortcuts,
  SalesmanFilter,
  VerificationFilter,
  dateRange,
  type VisitFilters,
} from "../../src/features/visits/visit-filters";
import { VisitRow } from "../../src/features/visits/visit-row";
import { useVisits } from "../../src/hooks/queries/useVisits";
import { useCursorPages, useListSearch } from "../../src/hooks/useCursorPages";
import { useOnline } from "../../src/hooks/useOnline";
import { ApiError } from "../../src/lib/apiClient";

export default function VisitHistory() {
  const insets = useSafeAreaInsets();
  const online = useOnline();
  const pages = useCursorPages();
  const { input, setInput, search } = useListSearch(pages.reset);
  const [filters, setFilters] = useState<VisitFilters>({});
  const { status, period, salesman } = filters;
  const queue = status === "review";
  const filtered = !!(salesman || period || status);
  const options = {
    filters,
    onChange(next: VisitFilters) {
      pages.reset();
      setFilters(next);
    },
  };
  const { data, error, isPending, isFetching, isRefetching, refetch } =
    useVisits({
      ...pages.position,
      ...dateRange(period),
      search: search || undefined,
      salesmanId: salesman?.id,
      ...(queue ? { queue: "review" } : { reviewStatus: status }),
    });
  if (error instanceof ApiError && error.status === 403)
    return <AccessDenied />;
  const showResults =
    data && (data.visits.length > 0 || (online && !error && !isFetching));
  const total = data?.pagination.totalCount;
  const refresh = () => (pages.cursor ? pages.reset() : void refetch());
  return (
    <View className="flex-1 bg-canvas">
      <PageHeader
        title="Visit history"
        refreshing={isFetching}
        onRefresh={online ? refresh : undefined}
      />
      <View className="flex-1 w-full max-w-4xl self-center">
        <ListToolbar
          searchPlaceholder="Search by shop name"
          searchMaxLength={160}
          search={input}
          onSearchChange={setInput}
          active={filtered}
          filterLabel="Filter visits"
          filters={
            <>
              <VerificationFilter {...options} />
              <SalesmanFilter {...options} />
            </>
          }
        />
        <FlatList
          key={JSON.stringify([
            search,
            status,
            salesman?.id,
            period,
            pages.cursor,
          ])}
          keyboardShouldPersistTaps="handled"
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingBottom: insets.bottom + 16,
            gap: 12,
          }}
          data={data?.visits}
          keyExtractor={(item) => item.id}
          refreshing={online && isRefetching}
          onRefresh={online ? refresh : undefined}
          ListHeaderComponent={
            <View className="gap-3">
              <HistoryShortcuts {...options} showQueue />
              {showResults && total !== undefined && (
                <Text
                  role="heading"
                  variant="heading-sm"
                  color="charcoal"
                  accessibilityLiveRegion="polite"
                >
                  {total} {total === 1 ? "visit" : "visits"}
                  {queue && " ready for review"}
                </Text>
              )}
              {!online ? (
                <Text role="alert">
                  {data?.visits.length
                    ? "You’re offline. Showing saved visits."
                    : data
                      ? "You’re offline. Reconnect to refresh visits."
                      : "Reconnect to load visits."}
                </Text>
              ) : error ? (
                <LoadError
                  message={
                    data?.visits.length
                      ? "Couldn’t refresh. Showing saved visits."
                      : error.message
                  }
                  onRetry={refetch}
                  retrying={isFetching}
                />
              ) : null}
            </View>
          }
          renderItem={({ item }) => (
            <VisitRow
              visit={item}
              onPress={() =>
                router.push({
                  pathname: "/visits/[id]",
                  params: { id: item.id },
                })
              }
            />
          )}
          ListEmptyComponent={
            isPending && online ? (
              <View
                accessible
                accessibilityLabel="Loading visits"
                className="gap-3"
              >
                <View className="bg-stone-border h-24 rounded-10" />
                <View className="bg-stone-border h-24 rounded-10" />
              </View>
            ) : showResults ? (
              <Card className="gap-2">
                <Text variant="heading-sm" color="charcoal">
                  {pages.cursor
                    ? "No more visits"
                    : search || period || salesman || (status && !queue)
                      ? "No matching visits"
                      : queue
                        ? "No visits awaiting review"
                        : "No visits recorded yet"}
                </Text>
                <Text>
                  {pages.cursor
                    ? "Go back to the previous page."
                    : search || filtered
                      ? "Try another shop name or change the filters."
                      : "Visits appear here when a Salesman checks in."}
                </Text>
              </Card>
            ) : null
          }
          ListFooterComponent={
            data || error || !online ? (
              <PageControls pages={pages} pagination={data?.pagination} />
            ) : null
          }
        />
      </View>
    </View>
  );
}
