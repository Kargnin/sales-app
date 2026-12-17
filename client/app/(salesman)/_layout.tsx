import { Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { hasPermission } from "@sales-app/shared";
import { RouteGuard } from "../../src/components/layout/route-guard";
import { useTabBarOptions } from "../../src/components/layout/use-tab-bar-options";

export default function SalesmanLayout() {
  const options = useTabBarOptions();
  return (
    <RouteGuard permission="salesman:access">
      {({ role }) => (
        <Tabs backBehavior="history" screenOptions={options}>
          <Tabs.Protected guard={hasPermission(role, "notifications:read")}>
            <Tabs.Screen
              name="field/index"
              options={{
                title: "Activity",
                tabBarAccessibilityLabel: "Activity, tab, 1 of 2",
                tabBarIcon: ({ color, focused }) => (
                  <Ionicons
                    name={focused ? "time" : "time-outline"}
                    color={color}
                    size={22}
                  />
                ),
              }}
            />
          </Tabs.Protected>
          <Tabs.Protected guard={hasPermission(role, "profile:read")}>
            <Tabs.Screen
              name="field/me"
              options={{
                title: "Me",
                tabBarAccessibilityLabel: "Me, tab, 2 of 2",
                tabBarIcon: ({ color, focused }) => (
                  <Ionicons
                    name={focused ? "person" : "person-outline"}
                    color={color}
                    size={22}
                  />
                ),
              }}
            />
          </Tabs.Protected>
        </Tabs>
      )}
    </RouteGuard>
  );
}
