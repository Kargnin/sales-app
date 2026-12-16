import { useState } from "react";
import { View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { PageControls } from "../../../src/components/shared/PageControls";
import { Text } from "../../../src/components/ui/text";
import { Button } from "../../../src/components/ui/button";
import { Card } from "../../../src/components/ui/card";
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
import type { Shop } from "@sales-app/shared";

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

const filterOptions: FilterOption<Shop>[] = [
  {
    key: "approved",
    label: "Approved",
    predicate: (s) => s.approvalStatus === "approved",
  },
  {
    key: "pending",
    label: "Pending Approval",
    predicate: (s) => s.approvalStatus === "pending_approval",
  },
  {
    key: "rejected",
    label: "Rejected",
    predicate: (s) => s.approvalStatus === "rejected",
  },
];

function ErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <View className="px-4 pt-4">
      <Card className="items-center gap-3 border-ember-orange bg-surface-recessed">
        <Ionicons name="alert-circle-outline" size={24} color="#ff3e00" />
        <Text variant="body" color="ember" className="text-center">
          Failed to load shops. Pull down to retry or tap below.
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
  const [page, setPage] = useState(1);
  const { data, isLoading, error, refetch, isRefetching } = useShops(page);
  const [viewMode, setViewMode] = useState<"grid" | "map">("grid");
  const openShop = (shop: Shop) => router.push(`/(admin)/shops/${shop.id}`);

  return (
    <View className="flex-1 bg-canvas">
      <View className="flex-row items-center justify-between px-4 py-2 border-b border-stone-border bg-surface">
        <Text variant="heading-sm" color="charcoal">
          Outlets{data && ` (${data.pagination.totalCount})`}
        </Text>
        <Button
          accessibilityLabel="Register New Shop"
          onPress={() => router.push("/(admin)/shops/new")}
        >
          Register Shop
        </Button>
      </View>

      {error && <ErrorState onRetry={refetch} />}
      {mapsError && (
        <Text role="alert" className="px-4 pt-2">
          {mapsError}
        </Text>
      )}
      {data && (
        <View className="px-4">
          <PageControls pagination={data.pagination} onPageChange={setPage} />
        </View>
      )}
      {(data || isLoading) && (
        <FilterToolbar
          data={data?.shops ?? []}
          searchPlaceholder="Search this page by name, address or phone"
          searchKeys={["name", "addressLine", "primaryPhone"]}
          filterOptions={filterOptions}
          sortOptions={sortOptions}
        >
          {(filteredShops) =>
            shopMaps && viewMode === "map" && filteredShops.length ? (
              <shopMaps.ShopMapView
                key={page}
                shops={filteredShops}
                onShopPress={openShop}
              />
            ) : (
              <ShopGridView
                key={page}
                shops={filteredShops}
                isLoading={isLoading}
                isRefetching={isRefetching}
                onRefresh={refetch}
                onShopPress={openShop}
              />
            )
          }
        </FilterToolbar>
      )}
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
