import { useRef, useState, useImperativeHandle, forwardRef } from "react";
import { Alert, View, Pressable, ActivityIndicator } from "react-native";
import MapView, { Marker, type Region, type LatLng } from "react-native-maps";
import { useReducedMotion } from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import type { Shop } from "@sales-app/shared";
import { captureCurrentLocation } from "../capture-location";
import { shopStatusLabel } from "../ShopCard";

export interface ShopMapCanvasRef {
  centerOnShop: (coordinate: LatLng) => void;
}

interface ShopMapCanvasProps {
  shops: Shop[];
  onSelectShopFromMap?: (shopId: string) => void;
  selectedShopId?: string | null;
  onRegionChange?: (region: Region) => void;
  testID?: string;
}

// Native marker pins require literal colours. Match the info and ember tokens.
const pin = { selected: "#0090ff", regular: "#ff3e00" };

function coordinate({ latitude, longitude }: LatLng) {
  return { latitude, longitude };
}

export const ShopMapCanvas = forwardRef<ShopMapCanvasRef, ShopMapCanvasProps>(
  (
    {
      shops,
      onSelectShopFromMap,
      selectedShopId,
      onRegionChange,
      testID = "shop-map-canvas",
    },
    ref,
  ) => {
    const mapRef = useRef<MapView>(null);
    const ready = useRef(false);
    const laidOut = useRef(false);
    const reducedMotion = useReducedMotion();
    const [locating, setLocating] = useState(false);
    const centerOnShop = (location: LatLng) => {
      mapRef.current?.animateCamera(
        { center: coordinate(location) },
        { duration: reducedMotion ? 0 : 350 },
      );
    };
    useImperativeHandle(ref, () => ({ centerOnShop }));

    if (!shops.length) return null;

    const first = coordinate(shops[0].referenceLocation);
    const fitPage = () => {
      // Android requires both native readiness and a measured view for bounds.
      if (!ready.current || !laidOut.current) return;
      if (shops.length === 1) {
        centerOnShop(first);
        return;
      }
      mapRef.current?.fitToCoordinates(
        shops.map((shop) => coordinate(shop.referenceLocation)),
        {
          edgePadding: { top: 48, right: 64, bottom: 28, left: 32 },
          animated: !reducedMotion,
        },
      );
    };
    const nearMe = async () => {
      setLocating(true);
      const result = await captureCurrentLocation();
      if (!mapRef.current) return;
      setLocating(false);
      if (!result.ok) {
        Alert.alert("Couldn’t center the map", result.message);
        return;
      }
      mapRef.current.animateToRegion(
        {
          ...coordinate(result.proposal),
          latitudeDelta: 0.02,
          longitudeDelta: 0.02,
        },
        reducedMotion ? 0 : 350,
      );
    };

    return (
      <View testID={testID} className="flex-1 bg-canvas">
        <MapView
          ref={mapRef}
          style={{ flex: 1 }}
          initialRegion={{
            ...first,
            latitudeDelta: 0.01,
            longitudeDelta: 0.01,
          }}
          loadingEnabled
          toolbarEnabled={false}
          moveOnMarkerPress={false}
          onMapReady={() => {
            ready.current = true;
            if (shops.length > 1) fitPage();
          }}
          onLayout={({ nativeEvent: { layout } }) => {
            if (laidOut.current || !layout.width || !layout.height) return;
            laidOut.current = true;
            if (shops.length > 1) fitPage();
          }}
          onRegionChangeComplete={onRegionChange}
        >
          {shops.map((shop) => {
            const selected = shop.id === selectedShopId;
            const status = shopStatusLabel(shop);
            return (
              <Marker
                key={shop.id}
                testID={`shop-marker-${shop.id}`}
                coordinate={coordinate(shop.referenceLocation)}
                title={shop.name}
                description={status}
                accessibilityLabel={`${shop.name}, ${status}`}
                pinColor={selected ? pin.selected : pin.regular}
                zIndex={selected ? 1 : 0}
                onPress={() => {
                  centerOnShop(shop.referenceLocation);
                  onSelectShopFromMap?.(shop.id);
                }}
              />
            );
          })}
        </MapView>
        {onSelectShopFromMap && (
          <View className="absolute top-2 right-2 gap-2">
            <Pressable
              onPress={nearMe}
              disabled={locating}
              className="bg-surface w-[48px] h-[48px] rounded-pill border border-stone-border items-center justify-center"
              accessibilityLabel="Recenter map to my location"
              accessibilityRole="button"
              accessibilityState={{ busy: locating, disabled: locating }}
            >
              {locating ? (
                <ActivityIndicator />
              ) : (
                <Ionicons name="navigate" size={20} />
              )}
            </Pressable>
            <Pressable
              onPress={fitPage}
              className="bg-surface w-[48px] h-[48px] rounded-pill border border-stone-border items-center justify-center"
              accessibilityLabel="Fit shops on this page"
              accessibilityRole="button"
            >
              <Ionicons name="expand" size={20} />
            </Pressable>
          </View>
        )}
      </View>
    );
  },
);

ShopMapCanvas.displayName = "ShopMapCanvas";
