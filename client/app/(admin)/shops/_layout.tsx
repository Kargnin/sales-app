import { Stack } from "expo-router/stack";
import { useReducedMotion } from "react-native-reanimated";
import { AdminPageHeader } from "../../../src/components/layout/admin-page-header";

export const unstable_settings = { anchor: "index" };

export default function ShopsLayout() {
  const reducedMotion = useReducedMotion();
  return (
    <Stack
      screenOptions={{ animation: reducedMotion ? "none" : "slide_from_right" }}
    >
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="new" options={{ headerShown: false }} />
      <Stack.Screen
        name="[id]"
        options={{
          // A Visit can push the first screen in this stack. Its Back action
          // belongs to the parent navigator, which a native stack arrow misses.
          header: ({ options }) => (
            <AdminPageHeader title={options.title ?? "Shop Details"} />
          ),
        }}
      />
    </Stack>
  );
}
