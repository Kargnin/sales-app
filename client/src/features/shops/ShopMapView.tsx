import { useEffect, useRef, useState } from "react";
import { FlatList, PixelRatio, View, useWindowDimensions } from "react-native";
import type { Camera, Region } from "react-native-maps";
import { Ionicons } from "@expo/vector-icons";
import type { ShopMapItem as MapShop } from "@sales-app/shared";
import { Button } from "../../components/ui/button";
import { Text } from "../../components/ui/text";
import {
  ShopMapCanvas,
  type ShopMapCanvasRef,
} from "./components/ShopMapCanvas";
import { ShopMapItem } from "./components/ShopMapItem";

interface ShopMapViewProps {
  seedShops: MapShop[];
  shops: MapShop[];
  hasMore: boolean;
  online: boolean;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  region?: Region;
  camera?: Camera;
  onCameraChange: (camera: Camera) => void;
  searchedRegion?: Region;
  onRegionChange: (region: Region) => void;
  onSearchArea: (region: Region) => void;
  selectedShopId?: string;
  onSelectShop: (id: string) => void;
  onShopPress: (id: string) => void;
  testID?: string;
}

function moved(region: Region, searched: Region) {
  // Ignore native rounding when restoring a saved viewport.
  return (
    Math.abs(region.latitude - searched.latitude) >
      searched.latitudeDelta * 0.01 ||
    Math.abs(region.longitude - searched.longitude) >
      searched.longitudeDelta * 0.01 ||
    Math.abs(region.latitudeDelta - searched.latitudeDelta) >
      searched.latitudeDelta * 0.01 ||
    Math.abs(region.longitudeDelta - searched.longitudeDelta) >
      searched.longitudeDelta * 0.01
  );
}

export function ShopMapView({
  seedShops,
  shops,
  hasMore,
  online,
  loading,
  error,
  onRetry,
  region,
  camera,
  onCameraChange,
  searchedRegion,
  onRegionChange,
  onSearchArea,
  selectedShopId,
  onSelectShop,
  onShopPress,
  testID = "shop-map-view",
}: ShopMapViewProps) {
  const cards = useRef<FlatList<MapShop>>(null);
  const canvas = useRef<ShopMapCanvasRef>(null);
  const [width, setWidth] = useState(0);
  const { fontScale } = useWindowDimensions();
  const count = shops.length;
  const active = Math.max(
    0,
    shops.findIndex((shop) => shop.id === selectedShopId),
  );
  const pendingArea = region && searchedRegion && moved(region, searchedRegion);
  const step = PixelRatio.roundToNearestPixel(width - (count > 1 ? 56 : 20));
  const cardHeight = 116 * Math.max(1, fontScale);

  // Keep the selected id aligned on pin taps, resize and refreshed result order.
  useEffect(() => {
    if (step > 0) {
      cards.current?.scrollToOffset({ offset: active * step, animated: false });
    }
  }, [active, step]);

  const choose = (index: number) => {
    const shop = shops[index];
    if (!shop || active === index) return;
    onSelectShop(shop.id);
    canvas.current?.revealShop(shop.referenceLocation);
  };
  const position = hasMore
    ? `${active + 1} of ${count} shown · Zoom in for more`
    : `${count === 1 ? "1 shop" : `${active + 1} of ${count} shops`} in ${pendingArea ? "the previous" : "this"} area`;

  return (
    <View
      testID={testID}
      className="flex-1 bg-canvas"
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
    >
      <ShopMapCanvas
        ref={canvas}
        shops={shops}
        seedShops={seedShops}
        online={online}
        selectedShopId={shops[active]?.id}
        region={region}
        camera={camera}
        onCameraChange={onCameraChange}
        onRegionChange={onRegionChange}
        onSearchArea={onSearchArea}
        onSelectShopFromMap={onSelectShop}
      />
      {pendingArea && online && (
        <View
          style={{ position: "absolute", top: 12, left: 64, right: 64 }}
          className="items-center"
          pointerEvents="box-none"
        >
          <Button
            onPress={() => onSearchArea(region)}
            disabled={loading}
            className="py-2 px-4"
          >
            Search this area
          </Button>
        </View>
      )}
      <View
        className="border-t border-stone-border pb-3"
        style={{ minHeight: cardHeight + 60 }}
      >
        {error && (
          <View className="flex-row items-center gap-3 px-4 pt-2">
            <Text role="alert" className="flex-1">
              {error}
            </Text>
            {online && (
              <Button onPress={onRetry} loading={loading}>
                Retry
              </Button>
            )}
          </View>
        )}
        {count > 0 ? (
          <>
            <View className="flex-row items-center justify-center px-2 min-h-[48px]">
              {count > 1 && (
                <Button
                  accessibilityLabel="Previous shop"
                  variant="secondary"
                  className="w-[48px] p-0 bg-transparent"
                  disabled={active === 0}
                  onPress={() => choose(active - 1)}
                >
                  <Ionicons name="chevron-back" size={20} accessible={false} />
                </Button>
              )}
              <Text
                variant="label-medium"
                className="flex-1 text-center tabular-nums"
                accessibilityLiveRegion="polite"
              >
                {loading ? "Updating shops…" : position}
              </Text>
              {count > 1 && (
                <Button
                  accessibilityLabel="Next shop"
                  variant="secondary"
                  className="w-[48px] p-0 bg-transparent"
                  disabled={active === count - 1}
                  onPress={() => choose(active + 1)}
                >
                  <Ionicons
                    name="chevron-forward"
                    size={20}
                    accessible={false}
                  />
                </Button>
              )}
            </View>
            {step > 0 && (
              <FlatList
                ref={cards}
                testID="shop-map-cards"
                horizontal
                data={shops}
                extraData={active}
                keyExtractor={(shop) => shop.id}
                style={{ flexGrow: 0 }}
                contentContainerStyle={{
                  paddingHorizontal: (width - step) / 2,
                  minHeight: cardHeight,
                }}
                contentInsetAdjustmentBehavior="automatic"
                initialScrollIndex={active}
                getItemLayout={(_, index) => ({
                  length: step,
                  offset: index * step,
                  index,
                })}
                snapToInterval={step}
                disableIntervalMomentum
                decelerationRate="fast"
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                onMomentumScrollEnd={({ nativeEvent }) =>
                  choose(Math.round(nativeEvent.contentOffset.x / step))
                }
                renderItem={({ item, index }) => (
                  <View style={{ width: step, paddingHorizontal: 6 }}>
                    <ShopMapItem
                      shop={item}
                      selected={active === index}
                      position={index + 1}
                      onShopPress={onShopPress}
                    />
                  </View>
                )}
              />
            )}
          </>
        ) : !error ? (
          <View className="flex-1 items-center justify-center gap-1 px-4">
            <Text variant="label-medium" color="midnight" role="status">
              {loading
                ? "Finding shops in this area…"
                : pendingArea
                  ? "No shops in the previous area"
                  : "No shops in this area"}
            </Text>
            {!loading && <Text>Move the map or change your search.</Text>}
          </View>
        ) : null}
      </View>
    </View>
  );
}
