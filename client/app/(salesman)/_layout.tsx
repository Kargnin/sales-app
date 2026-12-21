import { Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { hasPermission, type UserRole } from "@sales-app/shared";
import { RouteGuard } from "../../src/components/layout/route-guard";
import { useTabBarOptions } from "../../src/components/layout/use-tab-bar-options";
import { useFieldSessions } from "../../src/hooks/queries/useFieldVisits";

export default function SalesmanLayout() {
  return (
    <RouteGuard permission="salesman:access">
      {({ role }) => <FieldTabs role={role} />}
    </RouteGuard>
  );
}

function FieldTabs({ role }: { role: UserRole }) {
  const options = useTabBarOptions();
  const { list, online } = useFieldSessions({ page: 1 });
  const count = online && !list.error && list.data?.pagination.totalCount;
  return (
    <Tabs backBehavior="history" screenOptions={options}>
      <Tabs.Protected guard={hasPermission(role, "shops:read")}>
        <Tabs.Screen
          name="field/index"
          options={{
            title: "Shops",
            tabBarAccessibilityLabel: "Shops, tab, 1 of 4",
            tabBarIcon: ({ color, focused }) => (
              <Ionicons
                name={focused ? "storefront" : "storefront-outline"}
                color={color}
                size={22}
              />
            ),
          }}
        />
      </Tabs.Protected>
      <Tabs.Protected guard={hasPermission(role, "visits:complete")}>
        <Tabs.Screen
          name="field/visits"
          options={{
            title: "Visits",
            tabBarAccessibilityLabel:
              "Visits, tab, 2 of 4" +
              (count ? ", " + count + " unfinished" : ""),
            tabBarBadge: count || undefined,
            tabBarIcon: ({ color, focused }) => (
              <Ionicons
                name={focused ? "location" : "location-outline"}
                color={color}
                size={22}
              />
            ),
          }}
        />
      </Tabs.Protected>
      <Tabs.Protected guard={hasPermission(role, "orders:read")}>
        <Tabs.Screen
          name="field/orders"
          options={{
            title: "Orders",
            tabBarAccessibilityLabel: "Orders, tab, 3 of 4",
            tabBarIcon: ({ color, focused }) => (
              <Ionicons
                name={focused ? "cart" : "cart-outline"}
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
            tabBarAccessibilityLabel: "Me, tab, 4 of 4",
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
  );
}
