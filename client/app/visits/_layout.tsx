import { Stack } from "expo-router/stack";
import { RouteGuard } from "../../src/components/layout/route-guard";

export default function VisitLayout() {
  return (
    <RouteGuard permission="visits:read-all">
      {() => (
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="index" options={{ title: "Visit history" }} />
          <Stack.Screen name="[id]" options={{ title: "Visit details" }} />
        </Stack>
      )}
    </RouteGuard>
  );
}
