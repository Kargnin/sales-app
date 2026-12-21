import Constants from "expo-constants";
import { Platform } from "react-native";
import { ShopMapCanvas } from "./components/ShopMapCanvas";
import { LocationPickerModal } from "./components/LocationPickerModal";
import { ShopMapView } from "./ShopMapView";

const views = { ShopMapCanvas, LocationPickerModal, ShopMapView };

export function getShopMaps() {
  if (
    Platform.OS === "android" &&
    Constants.expoConfig?.extra?.androidMapsConfigured !== true
  ) {
    return {
      shopMaps: null,
      mapsError: "Google Maps is not configured in this Android build.",
    };
  }
  return { shopMaps: views, mapsError: null };
}
