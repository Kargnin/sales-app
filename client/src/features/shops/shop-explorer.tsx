import {
  createRef,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
} from "react";
import { Keyboard, Modal, View } from "react-native";
import type { Camera, Region } from "react-native-maps";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Shop } from "@sales-app/shared";
import { ModalStatusBar } from "../../components/layout/modal-status-bar";
import type { NameSort } from "../../components/shared/FilterToolbar";
import { LoadError } from "../../components/shared/LoadError";
import { Text } from "../../components/ui/text";
import { AccessDenied } from "../../components/layout/route-guard";
import {
  useShopMap,
  type ShopMapFilters,
} from "../../hooks/queries/useShopMap";
import { useAuthStore } from "../../stores/authStore";
import { getShopMaps } from "./maps";
import { ShopViewToggleFAB } from "./ShopViewToggleFAB";

type MapPosition = {
  scope: string;
  filterKey: string;
  camera?: Camera;
  region?: Region;
  searchedRegion?: Region;
  selectedShopId?: string;
};

// Keep the camera and selection in the directory while the native map
// unmounts for a detail screen or a return to the list.
export function useShopExplorer(
  filters: ShopMapFilters,
  sort: NameSort,
  cursor?: string,
  submissions = false,
) {
  const user = useAuthStore((state) => state.user);
  const { shopMaps, mapsError } = getShopMaps();
  const scope = JSON.stringify([
    user?.tenantId,
    user?.id,
    user?.role,
    submissions,
  ]);
  const filterKey = JSON.stringify(filters);
  const listKey = JSON.stringify([scope, filterKey, sort, cursor]);
  const scrollOffset = useMemo(() => createRef<number>(), [listKey]);
  const [active, setActive] = useState(false);
  const [position, setPosition] = useState<MapPosition>({ scope, filterKey });
  if (scope !== position.scope || filterKey !== position.filterKey) {
    // Map filters refine the last confirmed area. A pan remains unconfirmed
    // until “Search this area”. List filters start from the new page instead.
    const keepArea = active && scope === position.scope;
    setPosition({
      scope,
      filterKey,
      camera: keepArea ? position.camera : undefined,
      region: keepArea ? position.region : undefined,
      searchedRegion: keepArea ? position.searchedRegion : undefined,
    });
  }

  const toggle = () => {
    Keyboard.dismiss();
    setActive(!active);
  };
  const available = !submissions && shopMaps;
  return {
    listKey,
    scrollOffset,
    mapsError,
    toggle: available && (
      <ShopViewToggleFAB
        destination={!active ? "Map" : user?.role === "admin" ? "Grid" : "List"}
        onToggle={toggle}
      />
    ),
    map:
      available && active
        ? {
            MapView: available.ShopMapView,
            onClose: toggle,
            filters,
            position,
            onCameraChange: (camera: Camera) =>
              setPosition((current) => ({ ...current, camera })),
            onRegionChange: (region: Region) =>
              setPosition((current) => ({ ...current, region })),
            onSearchArea: (region: Region) =>
              setPosition((current) => ({
                ...current,
                region,
                searchedRegion: region,
              })),
            onSelectShop: (selectedShopId: string) =>
              setPosition((current) => ({ ...current, selectedShopId })),
          }
        : null,
  };
}

type ShopExplorerProps = NonNullable<
  ReturnType<typeof useShopExplorer>["map"]
> & {
  children: ReactElement;
  online: boolean;
  searching: boolean;
  list: {
    data?: { shops: Shop[] };
    error: Error | null;
    isFetching: boolean;
    refetch: () => void;
  };
  onShopPress: (id: string) => void;
};

export function ShopExplorer({
  children,
  onClose,
  ...props
}: ShopExplorerProps) {
  const insets = useSafeAreaInsets();
  const [denied, setDenied] = useState(false);
  return (
    <Modal
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <View
        accessibilityViewIsModal
        onAccessibilityEscape={onClose}
        className="flex-1 bg-canvas"
        style={{
          paddingTop: insets.top,
          paddingBottom: insets.bottom,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        }}
      >
        <View className="w-full max-w-5xl self-center">{children}</View>
        {denied ? (
          <AccessDenied />
        ) : (
          <AreaResults
            key={props.position.scope}
            {...props}
            setDenied={setDenied}
          />
        )}
        <ModalStatusBar height={insets.top} />
      </View>
    </Modal>
  );
}

function AreaResults({
  MapView,
  list,
  filters,
  online,
  searching,
  position,
  setDenied,
  onShopPress,
  ...actions
}: Omit<ShopExplorerProps, "children" | "onClose"> & {
  setDenied: (denied: boolean) => void;
}) {
  const { query, denied } = useShopMap(
    filters,
    searching ? undefined : position.searchedRegion,
    online,
  );
  // Removing denied queries can cause mounted observers to read again as
  // the directory refreshes. Close the observer until the map is reopened.
  useEffect(() => {
    if (denied) setDenied(true);
  }, [denied, setDenied]);
  if (denied) return null;
  const seedShops = searching ? [] : (list.data?.shops ?? []);
  const saved = query.data?.shops.length;
  if (!online && !saved)
    return (
      <Text role="alert" className="p-4">
        Reconnect to load shops on the map.
      </Text>
    );
  if (!position.region && !seedShops.length && (searching || list.isFetching))
    return (
      <Text role="status" className="p-4">
        Finding shops…
      </Text>
    );
  if (!position.region && !seedShops.length)
    return (
      <View className="p-4">
        {list.error ? (
          <LoadError
            message="Couldn’t load shops for the map."
            onRetry={list.refetch}
          />
        ) : (
          <Text role="status">No shops found. Try another name or filter.</Text>
        )}
      </View>
    );

  return (
    <MapView
      {...actions}
      onShopPress={(id) => {
        Keyboard.dismiss();
        actions.onSelectShop(id);
        onShopPress(id);
      }}
      seedShops={seedShops}
      camera={position.camera}
      region={position.region}
      searchedRegion={position.searchedRegion}
      selectedShopId={position.selectedShopId}
      online={online}
      shops={query.data?.shops ?? []}
      hasMore={query.data?.hasMore ?? false}
      loading={online && (query.isPending || query.isFetching)}
      error={
        !online
          ? "You’re offline. Showing saved shops."
          : query.error
            ? saved
              ? "Couldn’t update area. Showing saved shops."
              : "Couldn’t load shops in this area."
            : null
      }
      onRetry={query.refetch}
    />
  );
}
