import { useWindowDimensions } from "react-native";

// Keep a tablet's worth of usable content beside the permanent menu.
// Large system text needs room in the content and in the navigation.
export function useAdminLayout() {
  const { width, fontScale } = useWindowDimensions();
  const scale = Math.max(1, fontScale);
  const menuWidth = width / scale >= 1024 ? 256 * scale : 0;
  const contentWidth = (width - menuWidth) / scale;
  return {
    menuWidth,
    contentWidth,
    columns: Math.max(1, Math.min(4, Math.floor((contentWidth - 20) / 170))),
  };
}
