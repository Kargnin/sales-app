import { FlatList, View } from "react-native";
import { router, useIsFocused } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Shop } from "@sales-app/shared";
import { PageHeader } from "../../src/components/layout/page-header";
import { AccessDenied } from "../../src/components/layout/route-guard";
import { PageControls } from "../../src/components/shared/PageControls";
import { LoadError } from "../../src/components/shared/LoadError";
import { Button } from "../../src/components/ui/button";
import { Card } from "../../src/components/ui/card";
import { Text } from "../../src/components/ui/text";
import { ApprovalStatus } from "../../src/features/shops/review-details";
import { useCursorPages } from "../../src/hooks/useCursorPages";
import { useOnline } from "../../src/hooks/useOnline";
import { useShops } from "../../src/hooks/queries/useShops";
import { ApiError } from "../../src/lib/apiClient";

function PendingShop({ shop }: { shop: Shop }) {
  return (
    <Card className="mb-3 gap-3 md:flex-row md:items-center md:gap-6">
      <View className="md:flex-1 gap-1">
        <Text variant="heading-sm" color="midnight" role="heading">
          {shop.name}
        </Text>
        {shop.addressLine && <Text>{shop.addressLine}</Text>}
        <Text>{shop.primaryPhone}</Text>
      </View>
      <View className="flex-row items-center flex-wrap gap-2 justify-between md:gap-5">
        <ApprovalStatus shop={shop} compact />
        <Button
          className="px-4"
          accessibilityLabel={`Review ${shop.name}`}
          onPress={() => router.push(`/shop-approvals/${shop.id}`)}
        >
          Review shop
        </Button>
      </View>
    </Card>
  );
}

export default function ApprovalQueue() {
  const insets = useSafeAreaInsets();
  const pages = useCursorPages();
  const online = useOnline();
  const focused = useIsFocused();
  const { data, error, isFetching, isRefetching, isPending, refetch } =
    useShops(
      { ...pages.position, approvalStatus: "pending_approval" },
      { enabled: focused, staleTime: 0 },
    );
  if (error instanceof ApiError && error.status === 403)
    return <AccessDenied />;
  const refresh = () => (pages.cursor ? pages.reset() : void refetch());
  const total = data?.pagination.totalCount;
  return (
    <View className="flex-1 bg-canvas">
      <PageHeader
        title="Pending approvals"
        refreshing={isFetching}
        onRefresh={online ? refresh : undefined}
      />
      <View className="w-full flex-1 max-w-4xl self-center px-4">
        <FlatList
          key={pages.cursor}
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
          data={data?.shops ?? []}
          refreshing={online && isRefetching}
          onRefresh={online ? refresh : undefined}
          keyExtractor={(shop) => shop.id}
          renderItem={({ item }) => <PendingShop shop={item} />}
          ListHeaderComponent={
            <View className="gap-3 py-4">
              {!online ? (
                <Text role="alert">
                  {data?.shops.length
                    ? "You’re offline. Showing saved approvals."
                    : data
                      ? "You’re offline. Reconnect to refresh approvals."
                      : "Reconnect to load pending approvals."}
                </Text>
              ) : error ? (
                <LoadError
                  message={
                    data?.shops.length
                      ? "Couldn’t refresh. Showing saved approvals."
                      : "Couldn’t load pending approvals."
                  }
                  onRetry={refetch}
                  retrying={isFetching}
                />
              ) : null}
              {total !== undefined && total > 0 && (
                <Text
                  variant="display"
                  color="midnight"
                  role="heading"
                  accessibilityLiveRegion="polite"
                >
                  {total} {total === 1 ? "shop" : "shops"} awaiting review
                </Text>
              )}
            </View>
          }
          ListEmptyComponent={
            online && isPending ? (
              <View
                accessible
                accessibilityLabel="Loading approvals"
                className="gap-3"
              >
                <View className="h-32 bg-stone-border rounded-10" />
                <View className="h-32 bg-stone-border rounded-10" />
              </View>
            ) : data && online && !error && !isFetching ? (
              <Card className="gap-1">
                <Text variant="heading-sm" color="charcoal">
                  {pages.cursor
                    ? "No more shops on this page"
                    : "No pending approvals"}
                </Text>
                <Text>New and resubmitted shops appear here for review.</Text>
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
