import { useState } from "react";
import { View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import {
  useCursorPages,
  useListSearch,
} from "../../../src/hooks/useCursorPages";
import { PageControls } from "../../../src/components/shared/PageControls";
import { Text } from "../../../src/components/ui/text";
import { Button } from "../../../src/components/ui/button";
import { Card } from "../../../src/components/ui/card";
import { useDashboardMetrics } from "../../../src/hooks/queries/useDashboardMetrics";
import { useShops } from "../../../src/hooks/queries/useShops";
import {
  ShopGridView,
  getShopMaps,
  ShopViewToggleFAB,
} from "../../../src/features/shops";
import {
  FilterToolbar,
  type SortOption,
  type FilterOption,
} from "../../../src/components/shared/FilterToolbar";
import type { Shop, ShopStatus } from "@sales-app/shared";

const sortOptions: SortOption<Shop>[] = [
  {
    key: "name_asc",
    label: "Name (A-Z)",
    compare: (a, b) => a.name.localeCompare(b.name),
  },
  {
    key: "name_desc",
    label: "Name (Z-A)",
    compare: (a, b) => b.name.localeCompare(a.name),
  },
  {
    key: "status",
    label: "Status",
    compare: (a, b) => a.approvalStatus.localeCompare(b.approvalStatus),
  },
  {
    key: "newest",
    label: "Newest First",
    compare: (a, b) =>
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  },
  {
    key: "oldest",
    label: "Oldest First",
    compare: (a, b) =>
      new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  },
];

const filterOptions: FilterOption<ShopStatus>[] = [
  { key: "approved", label: "Approved" },
  { key: "pending_approval", label: "Pending Approval" },
  { key: "rejected", label: "Rejected" },
];

function ErrorState({
  onRetry,
  saved,
}: {
  onRetry: () => void;
  saved: boolean;
}) {
  return (
    <View className="px-4 pt-4">
      <Card className="items-center gap-3 border-ember-orange bg-surface-recessed">
        <Ionicons name="alert-circle-outline" size={24} color="#ff3e00" />
        <Text variant="body" color="ember" className="text-center">
          {saved
            ? "Couldn’t refresh shops. Showing saved shops."
            : "Failed to load shops. Check your connection and retry."}
        </Text>
        <Button variant="secondary" onPress={onRetry}>
          Retry
        </Button>
      </Card>
    </View>
  );
}

export default function AllShopsScreen() {
  const { shopMaps, mapsError } = getShopMaps();
  const pages = useCursorPages();
  const { input, setInput, search } = useListSearch(pages.reset);
  const [approvalStatus, setApprovalStatus] = useState<ShopStatus>();
  const { data, isLoading, error, refetch, isRefetching } = useShops({
    ...pages.position,
    search,
    approvalStatus,
  });
  const metrics = useDashboardMetrics();
  const count = metrics.error ? undefined : metrics.data?.pendingApprovals;
  const [viewMode, setViewMode] = useState<"grid" | "map">("grid");
  const openShop = (shop: Shop) => router.push(`/(admin)/shops/${shop.id}`);

  return (
    <View className="flex-1 bg-canvas">
      <View className="sm:flex-row gap-2 sm:items-center justify-between px-4 py-2 border-b border-stone-border bg-surface">
        <Text variant="heading-sm" color="charcoal">
          Outlets{data && ` (${data.pagination.totalCount})`}
        </Text>
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          <Button
            variant="secondary"
            className="px-2"
            onPress={() => router.push("/shop-approvals")}
          >
            {count === undefined
              ? "Pending approvals"
              : `Pending approvals (${count})`}
          </Button>
          <Button
            className="px-2"
            accessibilityLabel="Register New Shop"
            onPress={() => router.push("/(admin)/shops/new")}
          >
            Register Shop
          </Button>
        </View>
      </View>

      {error && <ErrorState onRetry={refetch} saved={!!data} />}
      {mapsError && (
        <Text role="alert" className="px-4 pt-2">
          {mapsError}
        </Text>
      )}
      {(data || error) && (
        <View className="px-4">
          <PageControls pagination={data?.pagination} pages={pages} />
        </View>
      )}
      <FilterToolbar
        data={data?.shops ?? []}
        searchPlaceholder="Search by name"
        search={input}
        onSearchChange={setInput}
        searchMaxLength={160}
        activeFilter={approvalStatus}
        onFilterChange={(status) => {
          pages.reset();
          setApprovalStatus(status);
        }}
        filterOptions={filterOptions}
        sortOptions={sortOptions}
      >
        {(filteredShops) =>
          !data && !isLoading ? null : shopMaps &&
            viewMode === "map" &&
            filteredShops.length ? (
            <shopMaps.ShopMapView
              key={pages.cursor}
              shops={filteredShops}
              onShopPress={openShop}
            />
          ) : (
            <ShopGridView
              key={pages.cursor}
              shops={filteredShops}
              isLoading={isLoading}
              isRefetching={isRefetching}
              onRefresh={() => {
                void refetch();
                void metrics.refetch();
              }}
              onReview={(shop) => router.push(`/shop-approvals/${shop.id}`)}
              onShopPress={openShop}
            />
          )
        }
      </FilterToolbar>
      {shopMaps && data && data.shops.length > 0 && (
        <ShopViewToggleFAB
          viewMode={viewMode}
          onToggle={() =>
            setViewMode((mode) => (mode === "grid" ? "map" : "grid"))
          }
        />
      )}
    </View>
  );
}
