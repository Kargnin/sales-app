import { useNativeVariable } from "react-native-css/native";

// Read global.css tokens for props that need a color instead of a class.
export function useThemeColor(name: string) {
  return useNativeVariable(`--color-${name}`) as string;
}
