import { Stack } from "expo-router";
import { RouteGuard } from "../../src/components/layout/route-guard";

export default function ShopApprovalsLayout() {
  return (
    <RouteGuard permission="shops:read-all">
      {() => (
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="index" options={{ title: "Pending approvals" }} />
          <Stack.Screen name="[id]" options={{ title: "Review shop" }} />
        </Stack>
      )}
    </RouteGuard>
  );
}
