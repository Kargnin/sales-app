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
import { useOnline } from "../../../src/hooks/useOnline";
import {
  ShopCard,
  ShopGridView,
  getShopMaps,
  ShopViewToggleFAB,
} from "../../../src/features/shops";
import {
  FilterToolbar,
  type NameSort,
} from "../../../src/components/shared/FilterToolbar";
import {
  approvalFilters,
  approvalLabels,
} from "../../../src/features/shops/ShopCard";
import { ApiError } from "../../../src/lib/apiClient";
import { openNewOrder } from "../../../src/features/orders/new-order-button";

export default function AllShopsScreen() {
  const focused = useIsFocused();
  const online = useOnline();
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
  const showResults =
    data && (data.shops.length > 0 || (online && !error && !isRefetching));
  const count =
    online && !metrics.error ? metrics.data?.pendingApprovals : undefined;
  const refresh = () => {
    if (!online) return;
    void refetch();
    void metrics.refetch();
  };
  const openShop = (shop: Shop) => router.push(`/(admin)/shops/${shop.id}`);
  const actionFor = (shop: Shop) => {
    if (!shop.archivedAt && shop.approvalStatus === "pending_approval")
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
  };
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
          filterOptions={approvalFilters}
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
        {!online ? (
          <Text role="alert" className="px-4 mb-2">
            {data?.shops.length
              ? "You’re offline. Showing saved shops."
              : data
                ? "You’re offline. Reconnect to refresh shops."
                : "Reconnect to load shops."}
          </Text>
        ) : error ? (
          <View className="px-4 mb-2">
            <LoadError
              message={
                data?.shops.length
                  ? "Couldn’t refresh shops. Showing saved shops."
                  : "Failed to load shops. Check your connection and retry."
              }
              onRetry={refresh}
              retrying={isRefetching}
            />
          </View>
        ) : metrics.error ? (
          <View className="px-4 mb-2">
            <LoadError
              message="Couldn’t update the pending approval count."
              onRetry={metrics.refetch}
              retrying={metrics.isFetching}
            />
          </View>
        ) : null}
        {mapsError && (
          <Text role="alert" className="px-4 mb-2">
            {mapsError}
          </Text>
        )}
        {showResults && (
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
            {online && isRefetching && " · Refreshing…"}
          </Text>
        )}
        {!showResults && (!online || error) && (
          <View className="px-4">{pageControls}</View>
        )}
        {online && isRefetching && !showResults && !error && (
          <Text role="status" className="px-4 pb-2">
            Refreshing shops…
          </Text>
        )}
      </View>
      {focused &&
        (showResults || (online && isPending)) &&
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
              isRefetching={online && isRefetching}
              onRefresh={refresh}
              empty={{
                title: "No shops found",
                message: "Try another name or filter, or register a shop.",
              }}
              renderShop={(shop) => (
                <ShopCard
                  shop={shop}
                  wide={contentWidth >= 768}
                  onPress={() => openShop(shop)}
                  action={actionFor(shop)}
                />
              )}
              footer={pageControls}
            />
          </View>
        ))}
    </View>
  );
}
