import { Stack } from "expo-router";
import { RouteGuard } from "../../src/components/layout/route-guard";

export default function SalesmanLayout() {
  return (
    <RouteGuard permission="salesman:access">
      {() => <Stack screenOptions={{ headerShown: false }} />}
    </RouteGuard>
  );
}
