import { useState } from "react";
import { View } from "react-native";
import { router, useIsFocused } from "expo-router";
import { isAvailableShop, type Shop, type ShopStatus } from "@sales-app/shared";
import {
  useCursorPages,
  useListSearch,
} from "../../../src/hooks/useCursorPages";
import { PageControls } from "../../../src/components/shared/PageControls";
import { AccessDenied } from "../../../src/components/layout/route-guard";
import { LoadError } from "../../../src/components/shared/LoadError";
import { Text } from "../../../src/components/ui/text";
import { Button } from "../../../src/components/ui/button";
import { useAdminLayout } from "../../../src/components/layout/use-admin-layout";
import { useDashboardMetrics } from "../../../src/hooks/queries/useDashboardMetrics";
import { useShops } from "../../../src/hooks/queries/useShops";
import {
  ShopGridView,
  getShopMaps,
  ShopViewToggleFAB,
} from "../../../src/features/shops";
import {
  FilterToolbar,
  type FilterOption,
  type NameSort,
} from "../../../src/components/shared/FilterToolbar";
import { approvalLabels } from "../../../src/features/shops/ShopCard";
import { ApiError } from "../../../src/lib/apiClient";
import { openNewOrder } from "../../../src/features/orders/new-order-button";

const filterOptions: FilterOption<ShopStatus>[] = [
  { key: "approved", label: "Approved" },
  { key: "pending_approval", label: "Pending Approval" },
  { key: "rejected", label: "Rejected" },
];

export default function AllShopsScreen() {
  const focused = useIsFocused();
  const { columns, contentWidth } = useAdminLayout();
  const { shopMaps, mapsError } = getShopMaps();
  const pages = useCursorPages();
  const { input, setInput, search } = useListSearch(pages.reset);
  const [approvalStatus, setApprovalStatus] = useState<ShopStatus>();
  const [sort, setSort] = useState<NameSort>("name_asc");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [viewMode, setViewMode] = useState<"grid" | "map">("grid");
  const { data, isPending, error, refetch, isRefetching } = useShops(
    {
      ...pages.position,
      search,
      sort,
      approvalStatus,
      includeArchived: includeArchived ? "true" : undefined,
    },
    { enabled: focused, staleTime: 0 },
  );
  const metrics = useDashboardMetrics();
  const count = metrics.error ? undefined : metrics.data?.pendingApprovals;
  const refresh = () => {
    void refetch();
    void metrics.refetch();
  };
  const openShop = (shop: Shop) => router.push(`/(admin)/shops/${shop.id}`);
  const pageControls = (
    <PageControls pagination={data?.pagination} pages={pages} />
  );
  if (error instanceof ApiError && error.status === 403)
    return <AccessDenied />;

  return (
    <View className="flex-1 bg-canvas">
      <View className="w-full max-w-5xl self-center">
        <View className="flex-row flex-wrap items-center justify-between px-4 pt-2 gap-2">
          <Button
            variant="secondary"
            className="px-3"
            onPress={() => router.push("/shop-approvals")}
          >
            {count === undefined
              ? "Pending approvals"
              : `Pending approvals (${count})`}
          </Button>
          <Button
            className="px-3"
            accessibilityLabel="Register New Shop"
            onPress={() => router.push("/(admin)/shops/new")}
          >
            Register Shop
          </Button>
        </View>
        <FilterToolbar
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
          sort={sort}
          onSortChange={(value) => {
            pages.reset();
            setSort(value);
          }}
          includeArchived={includeArchived}
          onIncludeArchivedChange={(include) => {
            pages.reset();
            setIncludeArchived(include);
          }}
        >
          {shopMaps && !!data?.shops.length && (
            <ShopViewToggleFAB
              viewMode={viewMode}
              onToggle={() =>
                setViewMode((mode) => (mode === "grid" ? "map" : "grid"))
              }
            />
          )}
        </FilterToolbar>
        {error && (
          <View className="px-4 mb-2">
            <LoadError
              message={
                data
                  ? "Couldn’t refresh shops. Showing saved shops."
                  : "Failed to load shops. Check your connection and retry."
              }
              onRetry={refresh}
            />
          </View>
        )}
        {mapsError && (
          <Text role="alert" className="px-4 mb-2">
            {mapsError}
          </Text>
        )}
        {data && (
          <Text
            variant="caption"
            className="px-4 mb-1"
            accessibilityLiveRegion="polite"
          >
            {data.pagination.totalCount}{" "}
            {data.pagination.totalCount === 1 ? "shop" : "shops"}
            {includeArchived && " · Including archived"}
            {approvalStatus && " · " + approvalLabels[approvalStatus]}
            {sort === "name_desc" && " · Z–A"}
          </Text>
        )}
        {!data && error && <View className="px-4">{pageControls}</View>}
      </View>
      {focused &&
        (data || isPending) &&
        (shopMaps && viewMode === "map" && data?.shops.length ? (
          <shopMaps.ShopMapView
            key={JSON.stringify([
              pages.cursor,
              search,
              approvalStatus,
              sort,
              includeArchived,
            ])}
            shops={data.shops}
            onShopPress={openShop}
            footer={pageControls}
          />
        ) : (
          <View className="flex-1 w-full max-w-5xl self-center">
            <ShopGridView
              key={pages.cursor}
              columns={columns}
              wide={contentWidth >= 768}
              shops={data?.shops ?? []}
              isLoading={isPending}
              isRefetching={isRefetching}
              onRefresh={refresh}
              actionFor={(shop) => {
                if (
                  !shop.archivedAt &&
                  shop.approvalStatus === "pending_approval"
                )
                  return {
                    label: "Review shop",
                    accessibilityLabel: `Review ${shop.name}`,
                    highlight: true,
                    onPress: () => router.push(`/shop-approvals/${shop.id}`),
                  };
                if (isAvailableShop(shop))
                  return {
                    label: "New Order",
                    accessibilityLabel: `New order for ${shop.name}`,
                    onPress: () => openNewOrder(shop.id),
                  };
                return {
                  label: "View details",
                  accessibilityLabel: `View details for ${shop.name}`,
                  onPress: () => openShop(shop),
                };
              }}
              onShopPress={openShop}
              footer={pageControls}
            />
          </View>
        ))}
    </View>
  );
}
