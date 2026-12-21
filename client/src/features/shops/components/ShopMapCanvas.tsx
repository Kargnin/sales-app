import { useRef, useState, useImperativeHandle, forwardRef } from "react";
import { Alert, Platform, View } from "react-native";
import MapView, {
  Marker,
  type Camera,
  type Region,
  type LatLng,
} from "react-native-maps";
import { Ionicons } from "@expo/vector-icons";
import type { ShopMapItem } from "@sales-app/shared";
import { Button } from "../../../components/ui/button";
import { captureCurrentLocation } from "../capture-location";
import { shopStatusLabel } from "../ShopCard";
import { ShopNumber } from "./ShopMapItem";

export interface ShopMapCanvasRef {
  revealShop: (coordinate: LatLng) => void;
}

interface ShopMapCanvasProps {
  shops: ShopMapItem[];
  seedShops?: ShopMapItem[];
  region?: Region;
  camera?: Camera;
  onCameraChange?: (camera: Camera) => void;
  onSelectShopFromMap?: (shopId: string) => void;
  selectedShopId?: string;
  onRegionChange?: (region: Region) => void;
  onSearchArea?: (region: Region) => void;
  online?: boolean;
  testID?: string;
}

function longitudeDistance(a: number, b: number) {
  return ((a - b + 540) % 360) - 180;
}

function fitsTarget(visible: Region, target: Region) {
  const scale = Math.min(
    visible.latitudeDelta / target.latitudeDelta,
    visible.longitudeDelta / target.longitudeDelta,
  );
  return (
    Math.abs(visible.latitude - target.latitude) <
      visible.latitudeDelta * 0.01 &&
    Math.abs(longitudeDistance(visible.longitude, target.longitude)) <
      visible.longitudeDelta * 0.01 &&
    Math.abs(scale - 1) < 0.01
  );
}

function fitRegion(shops: ShopMapItem[]): Region {
  const origin = shops[0].referenceLocation.longitude;
  const latitudes = shops.map(
    ({ referenceLocation }) => referenceLocation.latitude,
  );
  const offsets = shops.map(({ referenceLocation }) =>
    longitudeDistance(referenceLocation.longitude, origin),
  );
  const north = Math.max(...latitudes);
  const south = Math.min(...latitudes);
  const west = Math.min(...offsets);
  const east = Math.max(...offsets);
  // Leave room for pins at the edges, including a single shop or shared address.
  return {
    latitude: (north + south) / 2,
    longitude: longitudeDistance(origin + (west + east) / 2, 0),
    latitudeDelta: Math.max(0.01, (north - south) * 1.5),
    longitudeDelta: Math.min(360, Math.max(0.01, (east - west) * 1.5)),
  };
}

const control = "w-[48px] bg-surface border border-stone-border px-0 py-0";
const explorerStyle = [
  {
    featureType: "poi",
    elementType: "labels.icon",
    stylers: [{ visibility: "off" }],
  },
];

function ShopMarker({
  shop,
  position,
  selected,
  onSelect,
}: {
  shop: ShopMapItem;
  position: number;
  selected: boolean;
  onSelect?: (id: string) => void;
}) {
  const interactive = !!onSelect;
  const status = shopStatusLabel(shop);
  const { latitude, longitude } = shop.referenceLocation;
  // Google Maps caches custom marker bitmaps. Replace only the changed
  // bitmap so a deselected pin doesn't keep its previous, larger outline.
  return (
    <Marker
      key={`${position}-${selected}`}
      testID={`shop-marker-${shop.id}`}
      coordinate={{ latitude, longitude }}
      title={interactive ? undefined : shop.name}
      description={interactive ? undefined : status}
      anchor={interactive ? { x: 0.5, y: 0.5 } : undefined}
      tracksViewChanges={false}
      accessibilityLabel={`${shop.name}, ${status}`}
      accessibilityState={{ selected }}
      zIndex={selected ? 1 : 0}
      onPress={() => onSelect?.(shop.id)}
    >
      {interactive && (
        <View
          style={{ width: 48, height: 48 }}
          className="items-center justify-center"
          collapsable={false}
        >
          <ShopNumber position={position} selected={selected} />
        </View>
      )}
    </Marker>
  );
}

export const ShopMapCanvas = forwardRef<ShopMapCanvasRef, ShopMapCanvasProps>(
  (
    {
      shops,
      seedShops = shops,
      region,
      camera,
      onCameraChange,
      onSelectShopFromMap,
      selectedShopId,
      onRegionChange,
      onSearchArea,
      online,
      testID = "shop-map-canvas",
    },
    ref,
  ) => {
    const mapRef = useRef<MapView>(null);
    const ready = useRef(false);
    const laidOut = useRef(false);
    const searchAfterMove = useRef(false);
    const [locating, setLocating] = useState(false);
    const [mapError, setMapError] = useState(false);
    // Restoring bounds with newLatLngBounds repeatedly zooms out on Android.
    // Keep the provider's camera separate from the area used for queries.
    const [initialCamera] = useState(camera);
    const [initialRegion] = useState(
      () => region ?? (seedShops.length ? fitRegion(seedShops) : undefined),
    );
    useImperativeHandle(ref, () => ({
      revealShop({ latitude, longitude }) {
        if (!region) return;
        const inside =
          Math.abs(latitude - region.latitude) <= region.latitudeDelta / 2 &&
          Math.abs(longitudeDistance(longitude, region.longitude)) <=
            region.longitudeDelta / 2;
        if (inside) return;
        searchAfterMove.current = false;
        // Retain the user's zoom and heading when revealing an offscreen pin.
        mapRef.current?.setCamera({ center: { latitude, longitude } });
      },
    }));

    if (!initialRegion) return null;

    const readArea = async (next?: Region, search = true) => {
      if (!mapRef.current || !onSearchArea) return;
      setMapError(false);
      try {
        const camera = await mapRef.current.getCamera();
        if (!mapRef.current) return;
        let visible = next;
        if (!visible) {
          // The provider expands one axis to match the measured map.
          const { northEast, southWest } =
            await mapRef.current.getMapBoundaries();
          if (!mapRef.current) return;
          const span = northEast.longitude - southWest.longitude;
          const longitudeDelta = span < 0 ? span + 360 : span;
          visible = {
            latitude: (northEast.latitude + southWest.latitude) / 2,
            longitude: longitudeDistance(
              southWest.longitude + longitudeDelta / 2,
              0,
            ),
            latitudeDelta: northEast.latitude - southWest.latitude,
            longitudeDelta,
          };
        }
        onCameraChange?.(camera);
        onRegionChange?.(visible);
        if (search) onSearchArea(visible);
      } catch {
        if (mapRef.current) setMapError(true);
      }
    };

    const readInitialArea = () => {
      if (ready.current && laidOut.current && !region) void readArea();
    };

    const moveAndSearch = (next: Region) => {
      // A no-op camera command may not emit a completion. The provider
      // expands one of the two spans to preserve the map's aspect ratio.
      if (region && fitsTarget(region, next)) {
        onSearchArea?.(region);
        return;
      }
      searchAfterMove.current = true;
      mapRef.current?.animateToRegion(next, 0);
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
      const { latitude, longitude } = result.proposal;
      moveAndSearch({
        latitude,
        longitude,
        latitudeDelta: 0.02,
        longitudeDelta: 0.02,
      });
    };

    const fitShops = shops.length ? shops : seedShops;
    return (
      <View testID={testID} className="flex-1 bg-canvas">
        <MapView
          ref={mapRef}
          style={{ flex: 1 }}
          initialRegion={initialCamera ? undefined : initialRegion}
          initialCamera={initialCamera}
          customMapStyle={
            onSelectShopFromMap && Platform.OS === "android"
              ? explorerStyle
              : undefined
          }
          loadingEnabled
          toolbarEnabled={false}
          moveOnMarkerPress={false}
          onMapReady={() => {
            ready.current = true;
            void readInitialArea();
          }}
          onLayout={({ nativeEvent: { layout } }) => {
            if (laidOut.current || !layout.width || !layout.height) return;
            laidOut.current = true;
            void readInitialArea();
          }}
          onRegionChangeComplete={(next, details) => {
            if (!region) return;
            // Android reports east minus west, which is negative at the date line.
            const visible =
              next.longitudeDelta < 0
                ? { ...next, longitudeDelta: next.longitudeDelta + 360 }
                : next;
            void readArea(
              visible,
              searchAfterMove.current && !details?.isGesture,
            );
            searchAfterMove.current = false;
          }}
        >
          {shops.map((shop, index) => (
            <ShopMarker
              key={shop.id}
              shop={shop}
              position={index + 1}
              selected={shop.id === selectedShopId}
              onSelect={onSelectShopFromMap}
            />
          ))}
        </MapView>
        {mapError && (
          <Button
            style={{ position: "absolute", left: 12, top: 12 }}
            onPress={() => readArea()}
          >
            Retry map
          </Button>
        )}
        {onSelectShopFromMap && (
          <View
            style={{ position: "absolute", top: 12, right: 12 }}
            className="gap-2"
          >
            <Button
              onPress={nearMe}
              disabled={!online || !region}
              loading={locating}
              variant="secondary"
              className={control}
              accessibilityLabel="Recenter map to my location"
            >
              {!locating && (
                <Ionicons name="locate-outline" size={22} accessible={false} />
              )}
            </Button>
            <Button
              onPress={() => moveAndSearch(fitRegion(fitShops))}
              disabled={!online || !region || !fitShops.length || locating}
              variant="secondary"
              className={control}
              accessibilityLabel="Fit shops"
            >
              <Ionicons name="expand" size={20} accessible={false} />
            </Button>
          </View>
        )}
      </View>
    );
  },
);

ShopMapCanvas.displayName = "ShopMapCanvas";
