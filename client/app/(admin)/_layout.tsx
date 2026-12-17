import { router, Tabs, useSegments } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { View, useWindowDimensions } from "react-native";
import type { User } from "@sales-app/shared";
import { TabHeader, greeting } from "../../src/components/layout/tab-header";
import { RouteGuard } from "../../src/components/layout/route-guard";
import { useAdminLayout } from "../../src/components/layout/use-admin-layout";
import { useTabBarOptions } from "../../src/components/layout/use-tab-bar-options";
import { SideMenu } from "../../src/components/layout/SideMenu";
import {
  adminTabs,
  getMenuItems,
  settingsItem,
} from "../../src/components/layout/sideMenuItems";
import { InboxBell } from "../../src/features/notifications/notification-bell";
import { useUIStore } from "../../src/stores/uiStore";

// Share the width by label length, including the tab button's inner padding.
const tabWidths: Record<string, number> = {
  dashboard: 96,
  shops: 62,
  orders: 68,
  products: 76,
  team: 58,
};

function GlobalHeader({ user, pinned }: { user: User; pinned: boolean }) {
  const segments = useSegments();
  const activeTab = segments.at(1);
  const openDrawer = useUIStore((s) => s.openDrawer);
  if (
    (activeTab === "shops" ||
      activeTab === "products" ||
      activeTab === "orders" ||
      activeTab === "team") &&
    segments.at(2)
  )
    return null;
  const title =
    activeTab === "dashboard"
      ? greeting(user.username)
      : [...adminTabs, settingsItem].find((item) => item.name === activeTab)
          ?.label;

  if (!title) return null;
  return (
    <TabHeader
      title={title}
      avatar={
        pinned ? undefined : { label: "Open side menu", onPress: openDrawer }
      }
    >
      <InboxBell key={activeTab} />
    </TabHeader>
  );
}

function AdminTabs({ user }: { user: User }) {
  const insets = useSafeAreaInsets();
  const segments = useSegments();
  const items = getMenuItems(user.role);
  const { menuWidth } = useAdminLayout();
  const { width } = useWindowDimensions();
  const pinned = menuWidth > 0;
  const tabOptions = useTabBarOptions();

  return (
    <SideMenu user={user} items={items} menuWidth={menuWidth}>
      <View
        className="flex-1 bg-canvas"
        style={{ paddingBottom: pinned ? insets.bottom : 0 }}
      >
        <GlobalHeader user={user} pinned={pinned} />
        <Tabs
          backBehavior="history"
          tabBar={pinned ? () => null : undefined}
          screenOptions={tabOptions}
        >
          {adminTabs.map((item, index) => (
            <Tabs.Protected key={item.name} guard={items.includes(item)}>
              <Tabs.Screen
                name={item.name}
                listeners={{
                  tabPress(event) {
                    // A Visit or notification can open detail as the sole
                    // screen. Reselecting the tab should still open its list.
                    if (
                      segments.at(1) === item.name &&
                      segments.at(2) === "[id]"
                    ) {
                      event.preventDefault();
                      router.dismissTo(item.href);
                    }
                  },
                }}
                options={{
                  title: item.tabLabel,
                  tabBarAccessibilityLabel: `${item.tabLabel}, tab, ${index + 1} of ${adminTabs.length}`,
                  tabBarItemStyle: {
                    flex: width < 500 ? tabWidths[item.name] : 1,
                  },
                  tabBarHideOnKeyboard:
                    item.name === "shops" ||
                    item.name === "products" ||
                    item.name === "orders" ||
                    item.name === "team",
                  tabBarIcon: ({ color, focused }) => (
                    <Ionicons
                      name={focused ? item.activeIcon : item.icon}
                      size={22}
                      color={color}
                    />
                  ),
                }}
              />
            </Tabs.Protected>
          ))}
          <Tabs.Protected guard={items.includes(settingsItem)}>
            <Tabs.Screen
              name={settingsItem.name}
              options={{
                href: null,
                title: settingsItem.label,
                tabBarHideOnKeyboard: true,
              }}
            />
          </Tabs.Protected>
        </Tabs>
      </View>
    </SideMenu>
  );
}

export default function AdminLayout() {
  return (
    <RouteGuard permission="admin:access">
      {(user) => <AdminTabs user={user} />}
    </RouteGuard>
  );
}
