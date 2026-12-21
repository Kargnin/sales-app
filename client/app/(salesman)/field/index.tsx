import { useState } from "react";
import { Keyboard, View } from "react-native";
import { router, useIsFocused } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { hasPermission, type Shop, type ShopStatus } from "@sales-app/shared";
import { TabHeader } from "../../../src/components/layout/tab-header";
import { AccessDenied } from "../../../src/components/layout/route-guard";
import {
  FilterToolbar,
  type NameSort,
} from "../../../src/components/shared/FilterToolbar";
import { LoadError } from "../../../src/components/shared/LoadError";
import { PageControls } from "../../../src/components/shared/PageControls";
import { Button } from "../../../src/components/ui/button";
import { Text } from "../../../src/components/ui/text";
import { InboxBell } from "../../../src/features/notifications/notification-bell";
import { FieldDraftButton } from "../../../src/features/orders/field-draft-button";
import { FieldShopRow } from "../../../src/features/shops/field-shop-row";
import {
  approvalFilters,
  approvalLabels,
} from "../../../src/features/shops/ShopCard";
import { ShopGridView } from "../../../src/features/shops/ShopGridView";
import { ShopViewToggleFAB } from "../../../src/features/shops/ShopViewToggleFAB";
import { getShopMaps } from "../../../src/features/shops/maps";
import { useFieldShops } from "../../../src/hooks/queries/useShops";
import {
  useCursorPages,
  useListSearch,
} from "../../../src/hooks/useCursorPages";
import { useOnline } from "../../../src/hooks/useOnline";
import { useAuthStore } from "../../../src/stores/authStore";

export default function FieldShops() {
  const user = useAuthStore((state) => state.user);
  const focused = useIsFocused();
  const online = useOnline();
  const pages = useCursorPages();
  const { input, search, setInput } = useListSearch(pages.reset);
  const [submissions, setSubmissions] = useState(false);
  const [approvalStatus, setApprovalStatus] = useState<ShopStatus>();
  const [sort, setSort] = useState<NameSort>("name_asc");
  const [map, setMap] = useState(false);
  const { shopMaps, mapsError } = getShopMaps();
  const searching = input.trim() !== search;
  const { list, denied } = useFieldShops(
    submissions,
    { ...pages.position, search, sort, approvalStatus },
    focused && online && !searching,
  );
  if (!user || !focused) return null;
  if (denied) return <AccessDenied />;

  const { error, refetch, isFetching } = list;
  const data = searching ? undefined : list.data;
  const showResults =
    data && (data.shops.length > 0 || (online && !error && !isFetching));
  const loading = online && (searching || list.isPending);
  const openShop = (shop: Shop) =>
    router.push({
      pathname: "/field/shops/[shopId]",
      params: {
        shopId: shop.id,
        ...(submissions && { source: "submissions" }),
      },
    });
  const pageControls = (
    <PageControls pagination={data?.pagination} pages={pages} />
  );
  const resultsKey = JSON.stringify([
    submissions,
    search,
    sort,
    approvalStatus,
    pages.cursor,
  ]);
  const filtered = !!(search || approvalStatus || pages.cursor);
  const empty = filtered
    ? { title: "No shops found", message: "Try another name or filter." }
    : submissions
      ? {
          title: "No submissions yet",
          message: "Shops you register will appear here.",
        }
      : {
          title: "No available shops yet",
          message: "Approved shops will appear here for everyone on your team.",
        };

  return (
    <View className="flex-1 bg-canvas">
      <TabHeader
        title="Shops"
        subtitle={user.tenantName}
        avatar={{
          label: "Open my account",
          onPress: () => router.navigate("/(salesman)/field/me"),
        }}
      >
        <Button
          variant="secondary"
          className="w-[48px] px-0 bg-transparent active:bg-stone-border"
          accessibilityLabel="Refresh shops"
          disabled={!online || isFetching || searching}
          loading={online && isFetching}
          onPress={() => refetch()}
        >
          {!(online && isFetching) && (
            <Ionicons name="refresh-outline" size={22} />
          )}
        </Button>
        <InboxBell />
      </TabHeader>
      <View className="flex-1 w-full max-w-2xl self-center">
        {hasPermission(user.role, "shops:read-submissions") && (
          <View className="flex-row gap-2 px-4 pt-3">
            {["Available Shops", "My Submissions"].map((label, index) => {
              const selected = submissions === (index === 1);
              return (
                <Button
                  key={label}
                  className="flex-1 px-1 py-2"
                  variant={selected ? "primary" : "secondary"}
                  accessibilityState={{ selected }}
                  onPress={() => {
                    if (selected) return;
                    Keyboard.dismiss();
                    pages.reset();
                    setApprovalStatus(undefined);
                    setMap(false);
                    setSubmissions(index === 1);
                  }}
                >
                  {label}
                </Button>
              );
            })}
          </View>
        )}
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
          filterOptions={submissions ? approvalFilters : undefined}
          sort={sort}
          onSortChange={(value) => {
            pages.reset();
            setSort(value);
          }}
        >
          {!submissions && shopMaps && !!data?.shops.length && (
            <ShopViewToggleFAB
              list
              viewMode={map ? "map" : "grid"}
              onToggle={() => {
                Keyboard.dismiss();
                setMap(!map);
              }}
            />
          )}
        </FilterToolbar>
        {!online ? (
          <Text role="alert" className="px-4 pb-3">
            {data?.shops.length
              ? "You’re offline. Showing saved shops."
              : data
                ? "You’re offline. Reconnect to refresh shops."
                : "You’re offline. Reconnect to load shops."}
          </Text>
        ) : error && !searching ? (
          <View className="px-4 pb-3">
            <LoadError
              message={
                data?.shops.length
                  ? "Couldn’t refresh. Showing saved shops."
                  : "Couldn’t load shops. Check your connection and retry."
              }
              onRetry={refetch}
              retrying={isFetching}
            />
          </View>
        ) : null}
        {!submissions && mapsError && (
          <Text role="alert" className="px-4 mb-2">
            {mapsError}
          </Text>
        )}
        {hasPermission(user.role, "orders:submit") && <FieldDraftButton />}
        <View className="flex-row items-center gap-2 px-4 pb-2">
          <View className="flex-1">
            {showResults && (
              <Text accessibilityLiveRegion="polite">
                {data.pagination.totalCount}{" "}
                {data.pagination.totalCount === 1 ? "shop" : "shops"}
                {approvalStatus && " · " + approvalLabels[approvalStatus]}
                {sort === "name_desc" && " · Z–A"}
                {online && isFetching && " · Refreshing…"}
              </Text>
            )}
          </View>
          {hasPermission(user.role, "shops:register") && (
            <Button
              className="px-4 py-2"
              disabled={!online}
              onPress={() => {
                Keyboard.dismiss();
                router.push("/field/shops/new");
              }}
            >
              Register shop
            </Button>
          )}
        </View>
        {!showResults && !loading ? (
          <View className="px-4">{pageControls}</View>
        ) : map && shopMaps && data?.shops.length ? (
          <shopMaps.ShopMapView
            key={resultsKey}
            shops={data.shops}
            onShopPress={openShop}
            footer={pageControls}
          />
        ) : (
          <ShopGridView
            key={resultsKey}
            columns={1}
            wide={false}
            shops={data?.shops ?? []}
            isLoading={loading}
            isRefetching={online && list.isRefetching}
            onRefresh={() => {
              if (online && !searching) void refetch();
            }}
            empty={empty}
            renderShop={(shop) => (
              <FieldShopRow
                shop={shop}
                current={online && !error && !isFetching}
                onOpen={() => openShop(shop)}
              />
            )}
            footer={data ? pageControls : null}
          />
        )}
      </View>
    </View>
  );
}
