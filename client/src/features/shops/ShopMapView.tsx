import { useState, useRef, type ReactElement } from "react";
import { FlatList, View } from "react-native";
import type { Region } from "react-native-maps";
import type { Shop } from "@sales-app/shared";
import { Text } from "../../components/ui/text";
import {
  ShopMapCanvas,
  type ShopMapCanvasRef,
} from "./components/ShopMapCanvas";
import { ShopMapItem } from "./components/ShopMapItem";

interface ShopMapViewProps {
  shops: Shop[];
  onShopPress: (shop: Shop) => void;
  footer?: ReactElement;
  testID?: string;
}

export function ShopMapView({
  shops,
  onShopPress,
  footer,
  testID = "shop-map-view",
}: ShopMapViewProps) {
  const results = useRef<FlatList<Shop>>(null);
  const canvasRef = useRef<ShopMapCanvasRef>(null);
  const [selection, setSelection] = useState(shops[0]?.id);
  const [region, setRegion] = useState<Region>();
  const visibleShops = shops.filter(
    ({ referenceLocation: { latitude, longitude } }) =>
      !region ||
      (Math.abs(latitude - region.latitude) <= region.latitudeDelta / 2 &&
        Math.abs(longitude - region.longitude) <= region.longitudeDelta / 2),
  );
  const selected = visibleShops.find((shop) => shop.id === selection);
  // Keep the selected marker's detail action reachable even below the fold.
  const rows = selected
    ? [selected, ...visibleShops.filter((shop) => shop !== selected)]
    : visibleShops;

  const select = (id: string) => {
    setSelection(id);
    results.current?.scrollToOffset({ offset: 0, animated: false });
  };

  return (
    <View testID={testID} className="flex-1 bg-canvas">
      <ShopMapCanvas
        ref={canvasRef}
        shops={shops}
        onSelectShopFromMap={select}
        selectedShopId={selected?.id}
        onRegionChange={setRegion}
      />
      <View className="h-[42%] border-t border-stone-border">
        <FlatList
          ref={results}
          data={rows}
          keyExtractor={(shop) => shop.id}
          keyboardShouldPersistTaps="handled"
          contentInsetAdjustmentBehavior="automatic"
          ListFooterComponent={footer}
          ListFooterComponentStyle={{
            paddingHorizontal: 16,
            paddingBottom: 16,
          }}
          ListHeaderComponent={
            <Text
              variant="label-medium"
              className="px-4 py-2"
              accessibilityLiveRegion="polite"
            >
              In view · {rows.length} of {shops.length} on this page
            </Text>
          }
          ListEmptyComponent={
            <Text className="px-4 pb-2">
              Move the map or fit shops on this page to see them again.
            </Text>
          }
          renderItem={({ item }) => (
            <ShopMapItem
              shop={item}
              isSelected={item.id === selected?.id}
              onSelect={(shop) => {
                select(shop.id);
                canvasRef.current?.centerOnShop(shop.referenceLocation);
              }}
              onShopPress={onShopPress}
            />
          )}
        />
      </View>
    </View>
  );
}
