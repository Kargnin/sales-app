// Embedded maps are native-only. Keep react-native-maps out of the web bundle.
export function getShopMaps() {
  return { shopMaps: null, mapsError: null };
}
