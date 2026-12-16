import {
  useCallback,
  useMemo,
  useRef,
  useState,
  useImperativeHandle,
  forwardRef,
} from "react";
import { Alert, View, Platform, TouchableOpacity } from "react-native";
import MapView, {
  Marker,
  Region,
  PROVIDER_GOOGLE,
  type LatLng,
} from "react-native-maps";
import * as Location from "expo-location";
import { useReducedMotion } from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import type { Shop } from "@sales-app/shared";

export interface ShopMapCanvasRef {
  centerOnShop: (lat: number, lng: number) => void;
}

interface ShopMapCanvasProps {
  shops: Shop[];
  onSelectShopFromMap?: (shopId: string) => void;
  selectedShopId?: string | null;
  onRegionChange?: (region: Region) => void;
  testID?: string;
}

// ── Google Maps theme — minimal, matches app palette ─────────────────────

const mapTheme = [
  { elementType: "geometry", stylers: [{ color: "#f5f3f0" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#6b6764" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#f5f3f0" }] },
  {
    featureType: "administrative.locality",
    elementType: "labels.text.fill",
    stylers: [{ color: "#343433" }],
  },
  {
    featureType: "poi",
    elementType: "labels.text.fill",
    stylers: [{ color: "#848281" }],
  },
  {
    featureType: "poi.park",
    elementType: "geometry",
    stylers: [{ color: "#e8e4df" }],
  },
  {
    featureType: "poi.park",
    elementType: "labels.text.fill",
    stylers: [{ color: "#6b6764" }],
  },
  {
    featureType: "road",
    elementType: "geometry",
    stylers: [{ color: "#ffffff" }],
  },
  {
    featureType: "road",
    elementType: "labels.text.fill",
    stylers: [{ color: "#848281" }],
  },
  {
    featureType: "road.highway",
    elementType: "geometry",
    stylers: [{ color: "#e8e4df" }],
  },
  {
    featureType: "road.highway",
    elementType: "labels.text.fill",
    stylers: [{ color: "#474645" }],
  },
  {
    featureType: "road.arterial",
    elementType: "labels.text.fill",
    stylers: [{ color: "#6b6764" }],
  },
  {
    featureType: "water",
    elementType: "geometry",
    stylers: [{ color: "#dce8f0" }],
  },
  {
    featureType: "water",
    elementType: "labels.text.fill",
    stylers: [{ color: "#848281" }],
  },
  {
    featureType: "transit",
    elementType: "labels.text.fill",
    stylers: [{ color: "#848281" }],
  },
];

// ── Component ────────────────────────────────────────────────────────────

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
    const reducedMotion = useReducedMotion();
    const [isLocating, setIsLocating] = useState(false);
    const currentZoomRef = useRef(14);

    const deltaToZoom = useCallback((longitudeDelta: number) => {
      return Math.round(Math.log2(360 / longitudeDelta));
    }, []);

    const allCoords = useMemo<LatLng[]>(
      () =>
        shops.map(({ referenceLocation: { latitude, longitude } }) => ({
          latitude,
          longitude,
        })),
      [shops],
    );

    useImperativeHandle(
      ref,
      () => ({
        centerOnShop: (lat: number, lng: number) => {
          mapRef.current?.animateCamera(
            { center: { latitude: lat, longitude: lng } },
            { duration: reducedMotion ? 0 : 400 },
          );
        },
      }),
      [reducedMotion],
    );

    const fitAllCoords = useCallback(() => {
      if (allCoords.length > 0) {
        mapRef.current?.fitToCoordinates(allCoords, {
          edgePadding: { top: 60, right: 60, bottom: 120, left: 60 },
          animated: !reducedMotion,
        });
      }
    }, [allCoords, reducedMotion]);

    const hasInitializedCameraRef = useRef(false);

    const handleMapReady = useCallback(() => {
      if (!hasInitializedCameraRef.current) {
        hasInitializedCameraRef.current = true;
        if (allCoords.length > 1) fitAllCoords();
      }
    }, [fitAllCoords, allCoords.length]);

    const handleMarkerPress = useCallback(
      (shop: Shop) => {
        const { latitude, longitude } = shop.referenceLocation;
        mapRef.current?.animateCamera(
          { center: { latitude, longitude } },
          { duration: reducedMotion ? 0 : 400 },
        );
        onSelectShopFromMap?.(shop.id);
      },
      [onSelectShopFromMap, reducedMotion],
    );

    const handleNearMe = useCallback(async () => {
      setIsLocating(true);
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== "granted") {
          Alert.alert("Location permission is required to recenter the map.");
          return;
        }
        const loc = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        const targetZoom = Math.min(currentZoomRef.current + 3, 18);
        mapRef.current?.animateCamera(
          {
            center: {
              latitude: loc.coords.latitude,
              longitude: loc.coords.longitude,
            },
            zoom: targetZoom,
          },
          { duration: reducedMotion ? 0 : 500 },
        );
      } catch {
        Alert.alert("Unable to get your current location.");
      } finally {
        setIsLocating(false);
      }
    }, [reducedMotion]);

    const handleRegionChangeComplete = useCallback(
      (region: Region) => {
        currentZoomRef.current = deltaToZoom(region.longitudeDelta);
        onRegionChange?.(region);
      },
      [onRegionChange, deltaToZoom],
    );

    if (!shops.length) return null;
    return (
      <View testID={testID} className="flex-1 w-full h-full bg-canvas">
        <MapView
          ref={mapRef}
          provider={Platform.OS === "android" ? PROVIDER_GOOGLE : undefined}
          style={{ width: "100%", height: "100%", backgroundColor: "#faf9f7" }}
          initialRegion={{
            ...allCoords[0],
            latitudeDelta: 0.05,
            longitudeDelta: 0.05,
          }}
          showsUserLocation
          showsMyLocationButton={false}
          showsCompass
          loadingEnabled={true}
          loadingBackgroundColor="#faf9f7"
          loadingIndicatorColor="#ff3e00"
          customMapStyle={Platform.OS === "android" ? mapTheme : undefined}
          onMapReady={handleMapReady}
          onRegionChangeComplete={handleRegionChangeComplete}
        >
          {shops.map((shop) => {
            const { latitude, longitude } = shop.referenceLocation;
            const isSelected = shop.id === selectedShopId;
            return (
              <Marker
                key={shop.id}
                testID={`shop-marker-${shop.id}`}
                coordinate={{ latitude, longitude }}
                onPress={() => handleMarkerPress(shop)}
                tracksViewChanges={false}
              >
                <View
                  style={{
                    width: isSelected ? 44 : 38,
                    height: isSelected ? 44 : 38,
                    borderRadius: isSelected ? 22 : 19,
                    backgroundColor: isSelected ? "#121212" : "#ff3e00",
                    borderWidth: 3,
                    borderColor: "#ffffff",
                    alignItems: "center",
                    justifyContent: "center",
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 2 },
                    shadowOpacity: 0.35,
                    shadowRadius: 4,
                    elevation: 5,
                  }}
                >
                  <Ionicons
                    name="storefront"
                    size={isSelected ? 20 : 16}
                    color="#ffffff"
                  />
                </View>
              </Marker>
            );
          })}
        </MapView>

        {/* Floating Controls: Near Me + Fit All */}
        <View className="absolute top-4 right-4 z-10 gap-3 items-center">
          {/* Near Me */}
          <TouchableOpacity
            testID="near-me-button"
            onPress={handleNearMe}
            disabled={isLocating}
            activeOpacity={0.8}
            className="bg-surface/95 backdrop-blur-md w-11 h-11 rounded-full border border-stone-border items-center justify-center shadow-md"
            accessibilityLabel="Recenter map to my location"
            accessibilityRole="button"
          >
            <Ionicons
              name={isLocating ? "sync" : "navigate"}
              size={20}
              color="#0090ff"
            />
          </TouchableOpacity>

          {/* Fit all shop markers */}
          {allCoords.length > 0 && (
            <TouchableOpacity
              testID="fit-all-button"
              onPress={fitAllCoords}
              activeOpacity={0.8}
              className="bg-surface/95 backdrop-blur-md w-11 h-11 rounded-full border border-stone-border items-center justify-center shadow-md"
              accessibilityLabel="Fit all shops on map"
              accessibilityRole="button"
            >
              <Ionicons name="expand" size={20} color="#474645" />
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  },
);

ShopMapCanvas.displayName = "ShopMapCanvas";
